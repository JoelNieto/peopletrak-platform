import { createHash } from 'node:crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ACH_ROUTES_VERIFIED,
  type AchPayment,
  achLayoutFor,
  BANKS,
  buildAchFile,
} from '@peopletrak/catalogs';
import {
  companies,
  type Database,
  employees,
  payrollLines,
  payrollRuns,
  type Tx,
  withTenant,
} from '@peopletrak/db';
import type { PayslipResult } from '@peopletrak/payroll-engine';
import { and, asc, eq } from 'drizzle-orm';
import { zipSync } from 'fflate';
import type { MembershipContext } from '../../auth/request-context';
import {
  FIELD_CRYPTO,
  type FieldCrypto,
  mask,
} from '../../common/field-crypto';
import { DB } from '../../db/db.module';
import {
  OBJECT_STORAGE,
  type ObjectStorage,
} from '../../storage/object-storage';
import { runNotFound } from '../payroll-runs.service';
import { cents, fmtBalboas, runName, slug } from './labels';
import { type PayslipDoc, renderPayslips } from './payslip-pdf';

export interface OutputFile {
  bytes: Uint8Array;
  fileName: string;
  contentType: string;
}

export interface AchOutput extends OutputFile {
  sha256: string;
  count: number;
  total: string;
  layout: string;
}

type RunRow = typeof payrollRuns.$inferSelect;
type CompanyRow = typeof companies.$inferSelect;

const ACCOUNT_TYPE = { ahorros: 'ahorros', corriente: 'corriente' } as const;

/**
 * What an approved run produces (FRD-08): a payslip per employee, all of them
 * in a ZIP, and the ACH file for the bank. Everything comes from the stored
 * lines of a run that can no longer change, so a second download is the same
 * file (RN-SAL-02, RN-SAL-03).
 */
@Injectable()
export class PayrollOutputsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(FIELD_CRYPTO) private readonly crypto: FieldCrypto,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage | null,
  ) {}

  /** One employee's payslip (FR-COM-01). */
  async payslip(
    m: MembershipContext,
    runId: string,
    employeeId: string,
  ): Promise<OutputFile> {
    const { run, company, rows } = await this.load(m, runId, employeeId);
    if (!rows.length) {
      throw new NotFoundException({
        code: 'PAYSLIP_NOT_FOUND',
        message: 'Este colaborador no está en la planilla.',
      });
    }
    const docs = await this.docs(run, company, rows);
    return {
      bytes: await renderPayslips(docs),
      fileName: `${this.fileStem(run, company)}-${slug(docs[0].employee.name)}.pdf`,
      contentType: 'application/pdf',
    };
  }

  /** Every payslip of the run, one PDF each, in a ZIP (FR-COM-03). */
  async payslipsZip(m: MembershipContext, runId: string): Promise<OutputFile> {
    const { run, company, rows } = await this.load(m, runId);
    const docs = await this.docs(run, company, rows);
    const files: Record<string, [Uint8Array, { mtime: Date }]> = {};
    for (const doc of docs) {
      let name = `comprobante-${slug(doc.employee.name)}.pdf`;
      for (let n = 2; files[name]; n++)
        name = `comprobante-${slug(doc.employee.name)}-${n}.pdf`;
      // The run's approval as the date: same run, same ZIP.
      files[name] = [
        await renderPayslips([doc]),
        { mtime: run.approvedAt ?? new Date(0) },
      ];
    }
    return {
      bytes: zipSync(files, { level: 6 }),
      fileName: `comprobantes-${this.fileStem(run, company)}.zip`,
      contentType: 'application/zip',
    };
  }

  /**
   * The ACH file (FR-ACH-01..03): one payment per employee with a net to pay,
   * in the layout of the company's bank. It is refused, saying what to fix,
   * when an account is missing or the total would not match the run's net.
   */
  async ach(m: MembershipContext, runId: string): Promise<AchOutput> {
    const { run, company, rows } = await this.load(m, runId);
    if (!company.bankCode || !company.bankAccountEncrypted) {
      throw new ConflictException({
        code: 'ACH_NO_COMPANY_ACCOUNT',
        message:
          'Agrega la cuenta de la empresa en Configuración › Empresas para generar el archivo ACH.',
      });
    }
    const reference =
      run.kind === 'decimo'
        ? runName(run).replace('Décimo tercer mes ·', 'Decimo')
        : `Planilla ${runName(run)}`;
    const payable = rows.filter((r) => cents(r.line.net) !== 0);
    const negative = payable.filter((r) => cents(r.line.net) < 0);
    if (negative.length) {
      throw new ConflictException({
        code: 'ACH_NEGATIVE_NET',
        message: `Hay netos negativos: ${names(negative)}. Corrígelos en una planilla de ajuste.`,
      });
    }
    const payments: AchPayment[] = [];
    const missing: typeof payable = [];
    for (const row of payable) {
      const e = row.employee;
      const bank = BANKS.find((b) => b.code === e.bankCode);
      if (!bank || !e.bankAccountEncrypted || !e.bankAccountType) {
        missing.push(row);
        continue;
      }
      payments.push({
        route: bank.achRoute,
        bankName: bank.name,
        account: this.crypto.decrypt(e.bankAccountEncrypted),
        accountType: ACCOUNT_TYPE[e.bankAccountType],
        amount: twoDecimals(cents(row.line.net)),
        name: `${e.lastName} ${e.firstName}`,
        idDocument: this.crypto.decrypt(e.idDocumentEncrypted),
        reference,
      });
    }
    if (missing.length) {
      throw new ConflictException({
        code: 'ACH_MISSING_ACCOUNTS',
        message: `Sin cuenta bancaria: ${names(missing)}. Agrégala en su expediente o págales aparte; el archivo debe cubrir todo el neto de la planilla.`,
      });
    }
    const layout = achLayoutFor(company.bankCode);
    const file = buildAchFile(layout, payments);
    const runNet = rows.reduce((sum, r) => sum + cents(r.line.net), 0);
    if (file.totalCents !== runNet) {
      throw new ConflictException({
        code: 'ACH_TOTAL_MISMATCH',
        message: `El archivo suma ${fmtBalboas(file.totalCents / 100)} y el neto de la planilla es ${fmtBalboas(runNet / 100)}; no se genera.`,
      });
    }
    const bytes = new TextEncoder().encode(file.content);
    return {
      bytes,
      fileName: `ach-${this.fileStem(run, company)}.${layout.extension}`,
      contentType:
        layout.extension === 'csv'
          ? 'text/csv; charset=utf-8'
          : 'text/plain; charset=utf-8',
      sha256: createHash('sha256').update(bytes).digest('hex'),
      count: file.count,
      total: twoDecimals(file.totalCents),
      layout: layout.id,
    };
  }

  /** Whether the bank routes behind the ACH file were checked (#30). */
  get achRoutesVerified(): boolean {
    return ACH_ROUTES_VERIFIED;
  }

  private load(m: MembershipContext, runId: string, employeeId?: string) {
    return withTenant(this.db, m.organizationId, async (tx) => {
      const run = await this.findRun(tx, m, runId);
      const [company] = await tx
        .select()
        .from(companies)
        .where(eq(companies.id, run.companyId));
      const rows = await tx
        .select({ line: payrollLines, employee: employees })
        .from(payrollLines)
        .innerJoin(employees, eq(employees.id, payrollLines.employeeId))
        .where(
          and(
            eq(payrollLines.payrollRunId, run.id),
            employeeId ? eq(payrollLines.employeeId, employeeId) : undefined,
          ),
        )
        .orderBy(asc(employees.lastName), asc(employees.firstName));
      return { run, company, rows };
    });
  }

  /** RN-SAL-01: nothing comes out of a run that is not approved. */
  private async findRun(
    tx: Tx,
    m: MembershipContext,
    runId: string,
  ): Promise<RunRow> {
    const [run] = await tx
      .select()
      .from(payrollRuns)
      .where(eq(payrollRuns.id, runId));
    if (!run || (m.companyIds && !m.companyIds.includes(run.companyId)))
      throw runNotFound();
    if (run.status !== 'aprobada' && run.status !== 'pagada') {
      throw new ConflictException({
        code: 'RUN_NOT_APPROVED',
        message:
          'Los comprobantes y el archivo ACH salen de la planilla aprobada. Apruébala primero.',
      });
    }
    return run;
  }

  private async docs(
    run: RunRow,
    company: CompanyRow,
    rows: {
      line: typeof payrollLines.$inferSelect;
      employee: typeof employees.$inferSelect;
    }[],
  ): Promise<PayslipDoc[]> {
    const logo =
      company.logoKey && this.storage
        ? await this.storage.get(company.logoKey)
        : null;
    const name = runName(run);
    return rows.map(({ line, employee: e }) => {
      const result = line.result as PayslipResult;
      const bank = BANKS.find((b) => b.code === e.bankCode);
      return {
        company: {
          legalName: company.legalName,
          ruc: company.ruc,
          dv: company.dv,
          cssEmployerNumber: company.cssEmployerNumber,
          address: company.address,
          phone: company.phone,
          contactEmail: company.contactEmail,
        },
        logo,
        run: {
          id: run.id,
          name,
          start: run.periodStart,
          end: run.periodEnd,
          payDate: run.payDate,
          approvedAt: run.approvedAt ?? run.createdAt,
        },
        employee: {
          name: `${e.firstName} ${e.lastName}`,
          idDocument: mask(e.idDocumentLast4) ?? '—',
          position: e.position,
          department: e.department,
          socialSecurityNumber: e.socialSecurityNumber,
          account:
            bank && e.bankAccountLast4
              ? `${bank.name} · ${e.bankAccountType ?? ''} ${mask(e.bankAccountLast4)}`.replace(
                  '  ',
                  ' ',
                )
              : null,
        },
        lines: result.lines,
        totals: result.totals,
        vacationBalance: result.vacationBalance,
      };
    });
  }

  /** «155678912-2-2019-2027-01-16»: the company and the period. */
  private fileStem(run: RunRow, company: CompanyRow): string {
    // A décimo window starts on the 16th, like a regular quincena: say which.
    return run.kind === 'decimo'
      ? `${slug(company.ruc)}-decimo-${run.periodEnd}`
      : `${slug(company.ruc)}-${run.periodStart}`;
  }
}

function names(
  rows: { employee: { firstName: string; lastName: string } }[],
): string {
  const list = rows.map(
    (r) => `${r.employee.firstName} ${r.employee.lastName}`,
  );
  return list.length > 5
    ? `${list.slice(0, 5).join(', ')} y ${list.length - 5} más`
    : list.join(', ');
}

/** 154346 → «1543.46», without going through floating point. */
function twoDecimals(cents: number): string {
  return `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}
