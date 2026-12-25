import { resolve } from 'node:path';
/**
 * Integration tests against a real PostgreSQL: tenant isolation through RLS,
 * payroll immutability and the append-only audit log.
 *
 * Runs only when TEST_DATABASE_URL points at a disposable database owned by a
 * superuser (the test drops and recreates its schema), e.g.
 *   TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/peopletrak_test
 */
import {
  PANAMA_TABLES,
  calculateRegularPayslip,
} from '@peopletrak/payroll-engine';
import { eq, sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import { createDb, withTenant, type Database } from './client';
import { prepareTestDatabase } from './test-database';
import {
  absenceDiscounts,
  absences,
  auditLog,
  companies,
  employees,
  organizations,
  payrollLines,
  payrollNovelties,
  recurringDeductionMovements,
  recurringDeductions,
  payrollRuns,
  vacationPayments,
  vacationReturns,
} from './schema';
import { loadLegalTables, seedLegalTables } from './seed-legal-tables';

const url = process.env['TEST_DATABASE_URL'];
const MIGRATIONS = resolve(import.meta.dirname, '../../migrations');
const APP_ROLE = 'pt_app_test';

/** Drizzle wraps driver errors ("Failed query…"); match the PostgreSQL cause. */
async function expectDbError(p: Promise<unknown>, pattern: RegExp) {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e as Error & { cause?: Error },
  );
  expect(err, 'expected the query to fail').toBeDefined();
  expect(`${err?.message} | ${err?.cause?.message ?? ''}`).toMatch(pattern);
}

const ORG_A = '00000000-0000-4000-8000-00000000000a';
const ORG_B = '00000000-0000-4000-8000-00000000000b';
const CO_A = '00000000-0000-4000-8000-0000000000ca';
const CO_B = '00000000-0000-4000-8000-0000000000cb';

describe.skipIf(!url)('database (PostgreSQL)', () => {
  let admin: { db: Database; pool: Pool };
  let app: { db: Database; pool: Pool };
  let appUrl: string;

  beforeAll(async () => {
    const dbName = `${new URL(url as string).pathname.slice(1)}_db`;
    const test = await prepareTestDatabase(url as string, {
      database: dbName,
      appRole: APP_ROLE,
      migrationsFolder: MIGRATIONS,
    });
    admin = createDb(test.adminUrl);
    appUrl = test.appUrl;

    // Fixtures inserted as superuser (bypasses RLS).
    await admin.db.insert(organizations).values([
      { id: ORG_A, name: 'Org A' },
      { id: ORG_B, name: 'Org B' },
    ]);
    const company = (
      id: string,
      organizationId: string,
      legalName: string,
    ) => ({
      id,
      organizationId,
      legalName,
      ruc: '155678912-2-2019',
      dv: '45',
      cssEmployerNumber: '87-654-3210',
      riskRate: '0.98',
      payFrequency: 'quincenal' as const,
    });
    await admin.db
      .insert(companies)
      .values([
        company(CO_A, ORG_A, 'Comercial A, S.A.'),
        company(CO_B, ORG_B, 'Comercial B, S.A.'),
      ]);
    const employee = (
      organizationId: string,
      companyId: string,
      firstName: string,
    ) => ({
      organizationId,
      companyId,
      firstName,
      lastName: 'Test',
      idDocumentType: 'cedula' as const,
      idDocumentEncrypted: 'enc',
      idDocumentHash: `hash-${firstName}`,
      idDocumentLast4: '1450',
      hireDate: '2021-03-12',
      position: 'Analista',
    });
    await admin.db
      .insert(employees)
      .values([employee(ORG_A, CO_A, 'Ana'), employee(ORG_B, CO_B, 'Beto')]);

    app = createDb(appUrl);
  });

  afterAll(async () => {
    await app?.pool.end();
    await admin?.pool.end();
  });

  describe('tenant isolation', () => {
    it('returns nothing when no tenant is set', async () => {
      expect(await app.db.select().from(employees)).toHaveLength(0);
      expect(await app.db.select().from(companies)).toHaveLength(0);
    });

    it('only sees its own tenant rows', async () => {
      const rows = await withTenant(app.db, ORG_A, (tx) =>
        tx.select().from(employees),
      );
      expect(rows.map((r) => r.firstName)).toEqual(['Ana']);
      const orgs = await withTenant(app.db, ORG_A, (tx) =>
        tx.select().from(organizations),
      );
      expect(orgs.map((o) => o.id)).toEqual([ORG_A]);
    });

    it('cannot read another tenant even by id', async () => {
      const rows = await withTenant(app.db, ORG_A, (tx) =>
        tx.select().from(companies).where(eq(companies.id, CO_B)),
      );
      expect(rows).toHaveLength(0);
    });

    it('cannot write into another tenant', async () => {
      await expectDbError(
        withTenant(app.db, ORG_A, (tx) =>
          tx.insert(employees).values({
            organizationId: ORG_B,
            companyId: CO_B,
            firstName: 'Intruso',
            lastName: 'X',
            idDocumentType: 'cedula',
            idDocumentEncrypted: 'enc',
            idDocumentHash: 'hash-intruso',
            idDocumentLast4: '0000',
            hireDate: '2026-01-01',
            position: 'X',
          }),
        ),
        /row-level security/,
      );
    });

    it('cannot update or delete another tenant rows', async () => {
      const updated = await withTenant(app.db, ORG_A, (tx) =>
        tx
          .update(companies)
          .set({ legalName: 'Hacked' })
          .where(eq(companies.id, CO_B))
          .returning(),
      );
      expect(updated).toHaveLength(0);
      const [b] = await admin.db
        .select()
        .from(companies)
        .where(eq(companies.id, CO_B));
      expect(b.legalName).toBe('Comercial B, S.A.');
    });

    it('does not leak the tenant setting across pooled connections', async () => {
      await withTenant(app.db, ORG_A, (tx) => tx.select().from(employees));
      expect(await app.db.select().from(employees)).toHaveLength(0);
    });
  });

  describe('legal tables', () => {
    it('are seeded once and readable by the app, not writable', async () => {
      expect(await seedLegalTables(admin.db, 'seed')).toBeGreaterThan(0);
      expect(await seedLegalTables(admin.db, 'seed')).toBe(0);
      const tables = await loadLegalTables(app.db);
      expect(tables.css[0].version).toBe(PANAMA_TABLES.css[0].version);
      await expectDbError(
        app.db.execute(sql`update legal_table_versions set source = 'x'`),
        /permission denied/,
      );
    });
  });

  describe('payroll immutability', () => {
    it('locks approved runs and their lines', async () => {
      await withTenant(app.db, ORG_A, async (tx) => {
        const [emp] = await tx.select().from(employees);
        const [run] = await tx
          .insert(payrollRuns)
          .values({
            organizationId: ORG_A,
            companyId: CO_A,
            frequency: 'quincenal',
            periodStart: '2026-12-01',
            periodEnd: '2026-12-15',
            payDate: '2026-12-15',
            cutoffDate: '2026-12-15',
          })
          .returning();
        const result = calculateRegularPayslip(
          {
            employeeId: emp.id,
            monthlySalary: '1850.00',
            frequency: 'quincenal',
            period: {
              start: '2026-12-01',
              end: '2026-12-15',
              payDate: '2026-12-15',
            },
            employerRiskRate: '0.98',
          },
          PANAMA_TABLES,
        );
        await tx.insert(payrollLines).values({
          organizationId: ORG_A,
          payrollRunId: run.id,
          employeeId: emp.id,
          gross: result.totals.gross,
          deductions: result.totals.deductions,
          net: result.totals.net,
          employerCost: result.totals.employerCost,
          result,
        });
        await tx.insert(payrollNovelties).values({
          organizationId: ORG_A,
          payrollRunId: run.id,
          employeeId: emp.id,
          kind: 'bonificacion',
          amount: '100.00',
          description: 'Bono',
          createdBy: 'u1',
        });
        for (const status of [
          'calculada',
          'en_revision',
          'aprobada',
        ] as const) {
          await tx
            .update(payrollRuns)
            .set({ status })
            .where(eq(payrollRuns.id, run.id));
        }
      });

      await expectDbError(
        withTenant(app.db, ORG_A, (tx) =>
          tx.update(payrollLines).set({ net: '0.00' }),
        ),
        /immutable/,
      );
      await expectDbError(
        withTenant(app.db, ORG_A, (tx) =>
          tx.update(payrollRuns).set({ payDate: '2026-12-16' }),
        ),
        /immutable/,
      );
      await expectDbError(
        withTenant(app.db, ORG_A, (tx) => tx.delete(payrollNovelties)),
        /immutable/,
      );
      // Another tenant does not even see them.
      expect(
        await withTenant(app.db, ORG_B, (tx) =>
          tx.select().from(payrollNovelties),
        ),
      ).toEqual([]);

      // aprobada → pagada is the one allowed change.
      const paid = await withTenant(app.db, ORG_A, (tx) =>
        tx
          .update(payrollRuns)
          .set({ status: 'pagada', paidAt: '2026-12-15' })
          .returning(),
      );
      expect(paid[0].status).toBe('pagada');
    });

    it('rejects skipping lifecycle steps', async () => {
      await expectDbError(
        withTenant(app.db, ORG_A, async (tx) => {
          const [run] = await tx
            .insert(payrollRuns)
            .values({
              organizationId: ORG_A,
              companyId: CO_A,
              frequency: 'quincenal',
              periodStart: '2026-12-16',
              periodEnd: '2026-12-31',
              payDate: '2026-12-31',
              cutoffDate: '2026-12-31',
            })
            .returning();
          await tx
            .update(payrollRuns)
            .set({ status: 'aprobada' })
            .where(eq(payrollRuns.id, run.id));
        }),
        /Invalid payroll status transition/,
      );
    });
  });

  describe('loans and recurring deductions (FR-NOV-02)', () => {
    const deduction = (organizationId: string, companyId: string) => ({
      organizationId,
      companyId,
      kind: 'prestamo' as const,
      description: 'Préstamo',
      installment: '50.00',
      originalAmount: '200.00',
      balance: '200.00',
      startDate: '2026-12-01',
      createdBy: 'u1',
    });

    it('isolates deductions and movements by tenant', async () => {
      const [emp] = await withTenant(app.db, ORG_A, (tx) =>
        tx.select().from(employees),
      );
      const [d] = await withTenant(app.db, ORG_A, (tx) =>
        tx
          .insert(recurringDeductions)
          .values({ ...deduction(ORG_A, CO_A), employeeId: emp.id })
          .returning(),
      );
      expect(
        await withTenant(app.db, ORG_B, (tx) =>
          tx.select().from(recurringDeductions),
        ),
      ).toEqual([]);
      await expectDbError(
        withTenant(app.db, ORG_B, (tx) =>
          tx
            .insert(recurringDeductions)
            .values({ ...deduction(ORG_A, CO_A), employeeId: emp.id }),
        ),
        /row-level security/,
      );
      const moved = await withTenant(app.db, ORG_B, (tx) =>
        tx
          .update(recurringDeductions)
          .set({ balance: '0.00' })
          .where(eq(recurringDeductions.id, d.id))
          .returning(),
      );
      expect(moved).toEqual([]);
    });

    it('never deletes, and the saldo only goes down', async () => {
      const [d] = await withTenant(app.db, ORG_A, (tx) =>
        tx.select().from(recurringDeductions),
      );
      await expectDbError(
        withTenant(app.db, ORG_A, (tx) => tx.delete(recurringDeductions)),
        /permission denied/,
      );
      await expectDbError(
        withTenant(app.db, ORG_A, (tx) =>
          tx
            .update(recurringDeductions)
            .set({ originalAmount: '300.00' })
            .where(eq(recurringDeductions.id, d.id)),
        ),
        /do not change/,
      );
      const lowered = await withTenant(app.db, ORG_A, (tx) =>
        tx
          .update(recurringDeductions)
          .set({ balance: '150.00' })
          .where(eq(recurringDeductions.id, d.id))
          .returning(),
      );
      expect(lowered[0].balance).toBe('150.00');
      await expectDbError(
        withTenant(app.db, ORG_A, (tx) =>
          tx
            .update(recurringDeductions)
            .set({ balance: '180.00' })
            .where(eq(recurringDeductions.id, d.id)),
        ),
        /only goes down/,
      );
      // Amounts and status stay coherent.
      await expectDbError(
        withTenant(app.db, ORG_A, (tx) =>
          tx
            .update(recurringDeductions)
            .set({ status: 'pagado' })
            .where(eq(recurringDeductions.id, d.id)),
        ),
        /recurring_deductions_status/,
      );
    });

    it('keeps movements insert-only, one per run and deduction', async () => {
      const [d] = await withTenant(app.db, ORG_A, (tx) =>
        tx.select().from(recurringDeductions),
      );
      const [run] = await withTenant(app.db, ORG_A, (tx) =>
        tx
          .insert(payrollRuns)
          .values({
            organizationId: ORG_A,
            companyId: CO_A,
            frequency: 'quincenal',
            periodStart: '2027-02-01',
            periodEnd: '2027-02-15',
            payDate: '2027-02-15',
            cutoffDate: '2027-02-15',
          })
          .returning(),
      );
      const movement = {
        organizationId: ORG_A,
        deductionId: d.id,
        payrollRunId: run.id,
        amount: '50.00',
        balanceAfter: '100.00',
      };
      await withTenant(app.db, ORG_A, (tx) =>
        tx.insert(recurringDeductionMovements).values(movement),
      );
      await expectDbError(
        withTenant(app.db, ORG_A, (tx) =>
          tx.insert(recurringDeductionMovements).values(movement),
        ),
        /recurring_deduction_movements_uq/,
      );
      await expectDbError(
        withTenant(app.db, ORG_A, (tx) =>
          tx.update(recurringDeductionMovements).set({ amount: '1.00' }),
        ),
        /permission denied/,
      );
      expect(
        await withTenant(app.db, ORG_B, (tx) =>
          tx.select().from(recurringDeductionMovements),
        ),
      ).toEqual([]);
    });
  });

  describe('absences (FR-AUS-01/02)', () => {
    it('isolates absences and freezes the approved and discounted ones', async () => {
      const [emp] = await withTenant(app.db, ORG_A, (tx) =>
        tx.select().from(employees),
      );
      const values = {
        organizationId: ORG_A,
        companyId: CO_A,
        employeeId: emp.id,
        type: 'injustificada',
        startDate: '2027-03-01',
        endDate: '2027-03-05',
        employerDays: 0,
        tableVersion: 'Ausencias 2026',
        createdBy: 'u1',
      };
      const [absence] = await withTenant(app.db, ORG_A, (tx) =>
        tx.insert(absences).values(values).returning(),
      );
      expect(
        await withTenant(app.db, ORG_B, (tx) => tx.select().from(absences)),
      ).toEqual([]);
      await expectDbError(
        withTenant(app.db, ORG_B, (tx) => tx.insert(absences).values(values)),
        /row-level security/,
      );
      const update = (set: Partial<typeof absences.$inferInsert>) =>
        withTenant(app.db, ORG_A, (tx) =>
          tx.update(absences).set(set).where(eq(absences.id, absence.id)),
        );
      await expectDbError(update({ endDate: '2027-02-01' }), /absences_dates/);
      await expectDbError(update({ status: 'aprobada' }), /absences_status/);
      await update({ status: 'aprobada', approvedAt: new Date() });
      await expectDbError(
        update({ endDate: '2027-03-09' }),
        /only ends earlier or is annulled/,
      );

      const [run] = await withTenant(app.db, ORG_A, (tx) =>
        tx
          .insert(payrollRuns)
          .values({
            organizationId: ORG_A,
            companyId: CO_A,
            frequency: 'quincenal',
            periodStart: '2027-03-01',
            periodEnd: '2027-03-15',
            payDate: '2027-03-15',
            cutoffDate: '2027-03-15',
          })
          .returning(),
      );
      const discount = {
        organizationId: ORG_A,
        absenceId: absence.id,
        payrollRunId: run.id,
        day: '2027-03-03',
      };
      const insert = () =>
        withTenant(app.db, ORG_A, (tx) =>
          tx.insert(absenceDiscounts).values(discount),
        );
      await insert();
      await expectDbError(insert(), /absence_discounts_day_uq/);
      await expectDbError(
        withTenant(app.db, ORG_A, (tx) => tx.delete(absenceDiscounts)),
        /permission denied/,
      );
      expect(
        await withTenant(app.db, ORG_B, (tx) =>
          tx.select().from(absenceDiscounts),
        ),
      ).toEqual([]);
      await expectDbError(
        update({
          status: 'anulada',
          cancelledAt: new Date(),
          cancelledReason: 'x',
        }),
        /already discounted/,
      );
      await expectDbError(
        update({ endDate: '2027-03-02' }),
        /already discounted/,
      );
      await update({ endDate: '2027-03-03' });
    });

    it('pays vacations once, and takes back no more days than it paid', async () => {
      const [emp] = await withTenant(app.db, ORG_A, (tx) =>
        tx.select().from(employees),
      );
      const [run] = await withTenant(app.db, ORG_A, (tx) =>
        tx.select().from(payrollRuns),
      );
      const [vacation] = await withTenant(app.db, ORG_A, (tx) =>
        tx
          .insert(absences)
          .values({
            organizationId: ORG_A,
            companyId: CO_A,
            employeeId: emp.id,
            type: 'vacaciones',
            startDate: '2027-05-03',
            endDate: '2027-05-07',
            employerDays: 0,
            tableVersion: 'Vacaciones 2026',
            status: 'aprobada',
            approvedAt: new Date(),
            createdBy: 'u1',
          })
          .returning(),
      );
      const payment = {
        organizationId: ORG_A,
        absenceId: vacation.id,
        payrollRunId: run.id,
        days: 5,
      };
      const pay = (org: string) =>
        withTenant(app.db, org, (tx) =>
          tx.insert(vacationPayments).values(payment),
        );
      await expectDbError(pay(ORG_B), /row-level security/);
      await pay(ORG_A);
      await expectDbError(pay(ORG_A), /vacation_payments_absence_uq/);
      expect(
        await withTenant(app.db, ORG_B, (tx) =>
          tx.select().from(vacationPayments),
        ),
      ).toEqual([]);
      await expectDbError(
        withTenant(app.db, ORG_A, (tx) => tx.delete(vacationPayments)),
        /permission denied/,
      );
      // They can end earlier even over a day already discounted (FR-CIC-11).
      await withTenant(app.db, ORG_A, async (tx) => {
        await tx.insert(absenceDiscounts).values({
          organizationId: ORG_A,
          absenceId: vacation.id,
          payrollRunId: run.id,
          day: '2027-05-07',
        });
        await tx
          .update(absences)
          .set({ endDate: '2027-05-05' })
          .where(eq(absences.id, vacation.id));
      });
      const giveBack = (org: string, days: number) =>
        withTenant(app.db, org, (tx) =>
          tx.insert(vacationReturns).values({ ...payment, days }),
        );
      await expectDbError(giveBack(ORG_B, 1), /row-level security|than paid/);
      await expectDbError(giveBack(ORG_A, 6), /than paid/);
      await giveBack(ORG_A, 1);
      await expectDbError(
        withTenant(app.db, ORG_A, (tx) => tx.delete(vacationReturns)),
        /permission denied/,
      );
      await expectDbError(
        withTenant(app.db, ORG_A, (tx) =>
          tx
            .update(employees)
            .set({ vacationOpeningDays: '10' })
            .where(eq(employees.id, emp.id)),
        ),
        /employees_vacation_opening/,
      );
    });
  });

  describe('audit log', () => {
    it('is append-only and tenant-scoped', async () => {
      await withTenant(app.db, ORG_A, (tx) =>
        tx.insert(auditLog).values({
          organizationId: ORG_A,
          actorUserId: 'u1',
          actorRole: 'admin_org',
          action: 'employee.salary.update',
          entityType: 'employee',
        }),
      );
      await expectDbError(
        withTenant(app.db, ORG_A, (tx) =>
          tx.update(auditLog).set({ action: 'x' }),
        ),
        /permission denied|append-only/,
      );
      expect(
        await withTenant(app.db, ORG_B, (tx) => tx.select().from(auditLog)),
      ).toHaveLength(0);
      expect(
        await withTenant(app.db, ORG_A, (tx) => tx.select().from(auditLog)),
      ).toHaveLength(1);
    });
  });
});
