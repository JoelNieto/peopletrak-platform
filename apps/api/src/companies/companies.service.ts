import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  companies,
  type Database,
  employees,
  payrollRuns,
  type Tx,
  withTenant,
} from '@peopletrak/db';
import { and, asc, count, eq, inArray, sql } from 'drizzle-orm';
import type { MembershipContext } from '../auth/request-context';
import { FIELD_CRYPTO, type FieldCrypto, mask } from '../common/field-crypto';
import { companyArchived } from '../common/archived-company.filter';
import { isUniqueViolation } from '../common/pg-errors';
import { DB } from '../db/db.module';
import { last4, normalizeBankAccount } from '../employees/panama-id';
import { OBJECT_STORAGE, type ObjectStorage } from '../storage/object-storage';
import { contentTypeOfKey, logoFormat, MAX_LOGO_BYTES } from './logo-image';
import type {
  CreateCompanyInput,
  UpdateCompanyInput,
} from './companies.schemas';

export interface CompanySummary {
  id: string;
  legalName: string;
  ruc: string;
  dv: string;
  cssEmployerNumber: string;
  payFrequency: 'quincenal' | 'mensual';
  riskRate: string;
  /** Days before the pay date when novedades close (FR-CIC-14). */
  cutoffDays: number;
  /**
   * Changes with every new logo, null without one: the web asks for
   * `GET /companies/:id/logo?v=<logoVersion>` (#27).
   */
  logoVersion: string | null;
  /** Set when archived: read-only, out of the selector (#28). */
  archivedAt: Date | null;
}

/** One company for its settings page; the bank account always masked. */
export interface CompanyDetail extends CompanySummary {
  economicActivity: string | null;
  address: string | null;
  phone: string | null;
  contactEmail: string | null;
  bankCode: string | null;
  bankAccountType: 'ahorros' | 'corriente' | null;
  /** «•••4821», never the full number. */
  bankAccount: string | null;
  activeEmployeeCount: number;
  /** Any run at all fixes the pay frequency (FR-EMP-08). */
  payrollRunCount: number;
  /** Approved or paid runs: once there is one, the RUC and DV are fixed (#29). */
  approvedRunCount: number;
  /** Runs not yet paid: while there is one, the company can't be archived (#28). */
  unpaidRunCount: number;
  /** False when the server has no file storage: the logo can't be changed. */
  logoUploads: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const summaryColumns = {
  id: companies.id,
  legalName: companies.legalName,
  ruc: companies.ruc,
  dv: companies.dv,
  cssEmployerNumber: companies.cssEmployerNumber,
  payFrequency: companies.payFrequency,
  riskRate: companies.riskRate,
  cutoffDays: companies.cutoffDays,
  logoKey: companies.logoKey,
  archivedAt: companies.archivedAt,
};

function summary({
  logoKey,
  ...row
}: { logoKey: string | null } & Omit<CompanySummary, 'logoVersion'>) {
  return { ...row, logoVersion: versionOf(logoKey) };
}

@Injectable()
export class CompaniesService {
  private readonly logger = new Logger(CompaniesService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(FIELD_CRYPTO) private readonly crypto: FieldCrypto,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage | null,
  ) {}

  /** The logo's bytes and type; 404 when the company has none. */
  async logo(
    m: MembershipContext,
    companyId: string,
  ): Promise<{ bytes: Uint8Array; contentType: string }> {
    const key = await withTenant(this.db, m.organizationId, async (tx) => {
      await assertCompanyAccess(tx, m, companyId);
      const [c] = await tx
        .select({ logoKey: companies.logoKey })
        .from(companies)
        .where(eq(companies.id, companyId));
      return c.logoKey;
    });
    const bytes = key && this.storage ? await this.storage.get(key) : null;
    if (!key || !bytes) {
      throw new NotFoundException({
        code: 'LOGO_NOT_FOUND',
        message: 'Esta empresa no tiene logo.',
      });
    }
    return { bytes, contentType: contentTypeOfKey(key) };
  }

  /**
   * Stores a new logo (FR-EMP-12): PNG, JPEG or WebP up to 1 MB, checked by
   * its bytes. Each upload gets a new key under the organization; the old
   * file is removed once the company points at the new one.
   */
  async setLogo(
    m: MembershipContext,
    companyId: string,
    bytes: Uint8Array,
  ): Promise<{ before: string | null; after: CompanyDetail }> {
    const storage = this.requireStorage();
    if (bytes.length > MAX_LOGO_BYTES)
      throw fieldError(
        'logo',
        'El logo pesa más de 1 MB. Usa uno más liviano.',
      );
    const format = logoFormat(bytes);
    if (!format) throw fieldError('logo', 'Usa una imagen PNG, JPG o WebP.');
    // Access first, so a company of another tenant gets 404 before any
    // upload, and an archived one 409.
    await withTenant(this.db, m.organizationId, async (tx) => {
      await assertCompanyAccess(tx, m, companyId);
      const [c] = await tx
        .select({ archivedAt: companies.archivedAt })
        .from(companies)
        .where(eq(companies.id, companyId));
      if (c.archivedAt) throw companyArchived();
    });
    const key = `${m.organizationId}/companies/${companyId}/logo-${randomUUID()}.${format.extension}`;
    await storage.put(key, bytes, format.contentType);
    let before: string | null;
    let after: CompanyDetail;
    try {
      ({ before, after } = await this.replaceLogoKey(m, companyId, key));
    } catch (err) {
      await this.removeObject(key);
      throw err;
    }
    if (before) await this.removeObject(before);
    return { before: versionOf(before), after };
  }

  /** Removes the logo; does nothing when there is none. */
  async removeLogo(
    m: MembershipContext,
    companyId: string,
  ): Promise<{ before: string | null; after: CompanyDetail }> {
    this.requireStorage();
    const { before, after } = await this.replaceLogoKey(m, companyId, null);
    if (before) await this.removeObject(before);
    return { before: versionOf(before), after };
  }

  /**
   * Archives the company (FR-EMP-13): only without active employees and
   * with every run paid; the database checks it too. Archiving twice is a
   * no-op.
   */
  archive(m: MembershipContext, companyId: string) {
    return this.setArchived(m, companyId, true);
  }

  /** Makes an archived company editable again. */
  unarchive(m: MembershipContext, companyId: string) {
    return this.setArchived(m, companyId, false);
  }

  private setArchived(
    m: MembershipContext,
    companyId: string,
    archived: boolean,
  ): Promise<{ changed: boolean; after: CompanyDetail }> {
    return withTenant(this.db, m.organizationId, async (tx) => {
      await assertCompanyAccess(tx, m, companyId);
      const before = await this.detail(tx, companyId, true);
      if (!!before.archivedAt === archived)
        return { changed: false, after: before };
      if (archived && before.activeEmployeeCount > 0) {
        throw new ConflictException({
          code: 'COMPANY_HAS_ACTIVE_EMPLOYEES',
          message: `La empresa tiene ${before.activeEmployeeCount === 1 ? '1 colaborador activo' : `${before.activeEmployeeCount} colaboradores activos`}: liquídalos o trasládalos antes de archivarla.`,
        });
      }
      if (archived && before.unpaidRunCount > 0) {
        throw new ConflictException({
          code: 'COMPANY_HAS_OPEN_RUNS',
          message: `La empresa tiene ${before.unpaidRunCount === 1 ? '1 planilla sin pagar' : `${before.unpaidRunCount} planillas sin pagar`}: págalas o elimínalas antes de archivarla.`,
        });
      }
      await tx
        .update(companies)
        .set({ archivedAt: archived ? new Date() : null })
        .where(eq(companies.id, companyId));
      return { changed: true, after: await this.detail(tx, companyId) };
    });
  }

  private replaceLogoKey(
    m: MembershipContext,
    companyId: string,
    key: string | null,
  ) {
    return withTenant(this.db, m.organizationId, async (tx) => {
      await assertCompanyAccess(tx, m, companyId);
      const [c] = await tx
        .select({ logoKey: companies.logoKey })
        .from(companies)
        .where(eq(companies.id, companyId))
        .for('update');
      await tx
        .update(companies)
        .set({ logoKey: key, updatedAt: new Date() })
        .where(eq(companies.id, companyId));
      return { before: c.logoKey, after: await this.detail(tx, companyId) };
    });
  }

  private requireStorage(): ObjectStorage {
    if (!this.storage) {
      throw new ServiceUnavailableException({
        code: 'STORAGE_DISABLED',
        message:
          'El servidor no tiene almacenamiento de archivos configurado; no se puede cambiar el logo.',
      });
    }
    return this.storage;
  }

  /** A file left behind costs little; the request has already succeeded. */
  private async removeObject(key: string) {
    try {
      await this.storage?.delete(key);
    } catch (err) {
      this.logger.warn(`No se pudo borrar ${key}: ${String(err)}`);
    }
  }

  async list(m: MembershipContext): Promise<CompanySummary[]> {
    const rows = await withTenant(this.db, m.organizationId, (tx) =>
      tx
        .select(summaryColumns)
        .from(companies)
        .where(m.companyIds ? inArray(companies.id, m.companyIds) : undefined)
        .orderBy(asc(companies.legalName)),
    );
    return rows.map(summary);
  }

  async create(
    m: MembershipContext,
    input: CreateCompanyInput,
  ): Promise<CompanySummary> {
    const { bankAccount, ...data } = input;
    try {
      const [row] = await withTenant(this.db, m.organizationId, (tx) =>
        tx
          .insert(companies)
          .values({
            organizationId: m.organizationId,
            ...data,
            ...this.bankColumns(bankAccount),
          })
          .returning(summaryColumns),
      );
      return summary(row);
    } catch (err) {
      throw companyConflict(err);
    }
  }

  get(m: MembershipContext, companyId: string): Promise<CompanyDetail> {
    return withTenant(this.db, m.organizationId, async (tx) => {
      await assertCompanyAccess(tx, m, companyId);
      return this.detail(tx, companyId);
    });
  }

  /**
   * Replaces the company's data (FR-EMP-07). The pay frequency is fixed once
   * the company has a payroll run; an empty account number keeps the stored one.
   */
  async update(
    m: MembershipContext,
    companyId: string,
    input: UpdateCompanyInput,
  ): Promise<{ before: CompanyDetail; after: CompanyDetail }> {
    try {
      return await withTenant(this.db, m.organizationId, async (tx) => {
        await assertCompanyAccess(tx, m, companyId);
        const before = await this.detail(tx, companyId, true);
        if (
          input.payFrequency !== before.payFrequency &&
          before.payrollRunCount > 0
        ) {
          throw new ConflictException({
            code: 'PAY_FREQUENCY_LOCKED',
            message:
              'La empresa ya tiene planillas: su frecuencia de pago no puede cambiar.',
            fields: {
              payFrequency:
                'No se puede cambiar: la empresa ya tiene planillas.',
            },
          });
        }
        if (
          (input.ruc !== before.ruc || input.dv !== before.dv) &&
          before.approvedRunCount > 0
        ) {
          // What was filed with the CSS and the SIPE carries this RUC (#29).
          const message =
            'No se puede cambiar: la empresa ya tiene planillas aprobadas.';
          throw new ConflictException({
            code: 'RUC_LOCKED',
            message:
              'La empresa ya tiene planillas aprobadas: su RUC y su DV no pueden cambiar.',
            fields: {
              ...(input.ruc !== before.ruc && { ruc: message }),
              ...(input.dv !== before.dv && { dv: message }),
            },
          });
        }
        const { bankAccount, ...data } = input;
        if (data.bankCode && !bankAccount && !before.bankAccount) {
          throw fieldError('bankAccount', 'Escribe el número de cuenta.');
        }
        await tx
          .update(companies)
          .set({
            ...data,
            // Optional fields left empty are cleared, not kept.
            economicActivity: data.economicActivity ?? null,
            address: data.address ?? null,
            phone: data.phone ?? null,
            contactEmail: data.contactEmail ?? null,
            bankCode: data.bankCode ?? null,
            bankAccountType: data.bankAccountType ?? null,
            ...(!data.bankCode
              ? { bankAccountEncrypted: null, bankAccountLast4: null }
              : bankAccount
                ? this.bankColumns(bankAccount)
                : {}),
            updatedAt: new Date(),
          })
          .where(eq(companies.id, companyId));
        return { before, after: await this.detail(tx, companyId) };
      });
    } catch (err) {
      throw companyConflict(err);
    }
  }

  private bankColumns(bankAccount: string | undefined) {
    if (!bankAccount) return {};
    const digits = normalizeBankAccount(bankAccount);
    if (!digits)
      throw fieldError('bankAccount', 'La cuenta tiene de 6 a 20 dígitos.');
    return {
      bankAccountEncrypted: this.crypto.encrypt(digits),
      bankAccountLast4: last4(digits),
    };
  }

  private async detail(
    tx: Tx,
    companyId: string,
    lock = false,
  ): Promise<CompanyDetail> {
    const query = tx
      .select()
      .from(companies)
      .where(eq(companies.id, companyId));
    const [c] = lock ? await query.for('update') : await query;
    const [{ active }] = await tx
      .select({ active: count() })
      .from(employees)
      .where(
        and(eq(employees.companyId, companyId), eq(employees.status, 'activo')),
      );
    const [{ runs, approved, unpaid }] = await tx
      .select({
        runs: count(),
        approved: count(
          sql`case when ${payrollRuns.status} in ('aprobada', 'pagada') then 1 end`,
        ),
        unpaid: count(
          sql`case when ${payrollRuns.status} <> 'pagada' then 1 end`,
        ),
      })
      .from(payrollRuns)
      .where(eq(payrollRuns.companyId, companyId));
    return {
      id: c.id,
      legalName: c.legalName,
      ruc: c.ruc,
      dv: c.dv,
      cssEmployerNumber: c.cssEmployerNumber,
      payFrequency: c.payFrequency,
      riskRate: c.riskRate,
      cutoffDays: c.cutoffDays,
      economicActivity: c.economicActivity,
      address: c.address,
      phone: c.phone,
      contactEmail: c.contactEmail,
      bankCode: c.bankCode,
      bankAccountType: c.bankAccountType,
      bankAccount: mask(c.bankAccountLast4),
      activeEmployeeCount: active,
      payrollRunCount: runs,
      approvedRunCount: approved,
      unpaidRunCount: unpaid,
      archivedAt: c.archivedAt,
      logoVersion: versionOf(c.logoKey),
      logoUploads: this.storage !== null,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    };
  }
}

/** «logo-<uuid>.png» → the uuid: enough to tell one logo from the next. */
function versionOf(key: string | null): string | null {
  return key?.match(/logo-([0-9a-f-]+)\./)?.[1] ?? null;
}

function fieldError(field: string, message: string) {
  return new BadRequestException({
    code: 'VALIDATION_FAILED',
    message: 'Revisa los datos marcados.',
    fields: { [field]: message },
  });
}

/** A repeated RUC becomes 409 COMPANY_EXISTS; anything else passes through. */
function companyConflict(err: unknown): unknown {
  if (isUniqueViolation(err)) {
    return new ConflictException({
      code: 'COMPANY_EXISTS',
      message: 'Ya registraste una empresa con ese RUC.',
      fields: { ruc: 'Ya existe una empresa con este RUC.' },
    });
  }
  return err;
}

/**
 * Ensures the company exists in the tenant (RLS) and is within the
 * membership's company scope. 404 otherwise, so ids from other tenants are
 * indistinguishable from missing ones.
 */
export async function assertCompanyAccess(
  tx: Tx,
  m: MembershipContext,
  companyId: string,
): Promise<void> {
  if (m.companyIds && !m.companyIds.includes(companyId))
    throw companyNotFound();
  const [row] = await tx
    .select({ id: companies.id })
    .from(companies)
    .where(and(eq(companies.id, companyId)));
  if (!row) throw companyNotFound();
}

function companyNotFound() {
  return new NotFoundException({
    code: 'COMPANY_NOT_FOUND',
    message: 'No encontramos esa empresa.',
  });
}
