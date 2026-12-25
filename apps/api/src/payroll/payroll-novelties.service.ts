import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type Database,
  payrollLines,
  payrollNovelties,
  payrollRuns,
  type Tx,
  withTenant,
} from '@peopletrak/db';
import { and, eq } from 'drizzle-orm';
import type { MembershipContext } from '../auth/request-context';
import { DB } from '../db/db.module';
import type { NoveltyInput } from './payroll-novelties.schemas';
import {
  adjustableRuns,
  fieldError,
  noveltyWindow,
  type PayrollStatus,
  reopenIfCalculated,
  runNotFound,
  staffInPeriod,
} from './payroll-runs.service';
import { shortDate } from '../common/dates';
import { fmtAmount } from './outputs/labels';

type RunRow = typeof payrollRuns.$inferSelect;
type NoveltyRow = typeof payrollNovelties.$inferSelect;

export interface NoveltyChange {
  /** The novedad after the change; for a removal, as it was. */
  novelty: NoveltyRow;
  before: NoveltyRow | null;
  /** True when the change sent a calculated run back to draft (FR-CIC-05). */
  reopened: boolean;
  runStatus: PayrollStatus;
}

const LOCKED_MESSAGE: Partial<Record<PayrollStatus, string>> = {
  en_revision:
    'La planilla está en revisión. Para cambiar sus novedades, quien aprueba tiene que devolverla a borrador.',
  aprobada:
    'La planilla está aprobada y ya no cambia. Registra la novedad o el ajuste en el período siguiente.',
  pagada:
    'La planilla está pagada y ya no cambia. Registra la novedad o el ajuste en el período siguiente.',
};

/**
 * Novedades of a payroll run (FR-NOV-01): overtime, bonuses and manual
 * deductions. They can change while the run is a draft or calculated; a
 * calculated run goes back to draft (FR-CIC-05). From review on they are
 * locked, and from approval on the database refuses any change (FR-NOV-03).
 */
@Injectable()
export class PayrollNoveltiesService {
  constructor(@Inject(DB) private readonly db: Database) {}

  create(
    m: MembershipContext,
    userId: string,
    runId: string,
    input: NoveltyInput,
  ): Promise<NoveltyChange> {
    return withTenant(this.db, m.organizationId, async (tx) => {
      const run = await this.editableRun(tx, m, runId);
      await this.assertInPeriod(tx, run, input);
      const [novelty] = await tx
        .insert(payrollNovelties)
        .values({
          organizationId: m.organizationId,
          payrollRunId: run.id,
          createdBy: userId,
          ...input,
        })
        .returning();
      return this.done(tx, run, novelty, null);
    });
  }

  update(
    m: MembershipContext,
    runId: string,
    noveltyId: string,
    input: NoveltyInput,
  ): Promise<NoveltyChange> {
    return withTenant(this.db, m.organizationId, async (tx) => {
      const run = await this.editableRun(tx, m, runId);
      const before = await this.find(tx, run, noveltyId);
      await this.assertInPeriod(tx, run, input);
      const [novelty] = await tx
        .update(payrollNovelties)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(payrollNovelties.id, before.id))
        .returning();
      return this.done(tx, run, novelty, before);
    });
  }

  remove(
    m: MembershipContext,
    runId: string,
    noveltyId: string,
  ): Promise<NoveltyChange> {
    return withTenant(this.db, m.organizationId, async (tx) => {
      const run = await this.editableRun(tx, m, runId);
      const before = await this.find(tx, run, noveltyId);
      await tx
        .delete(payrollNovelties)
        .where(eq(payrollNovelties.id, before.id));
      return this.done(tx, run, before, before);
    });
  }

  private async done(
    tx: Tx,
    run: RunRow,
    novelty: NoveltyRow,
    before: NoveltyRow | null,
  ): Promise<NoveltyChange> {
    const reopened = await reopenIfCalculated(tx, run);
    return {
      novelty,
      before,
      reopened,
      runStatus: reopened ? 'borrador' : run.status,
    };
  }

  /** The run, locked, if its novedades can still change. */
  private async editableRun(
    tx: Tx,
    m: MembershipContext,
    runId: string,
  ): Promise<RunRow> {
    const [run] = await tx
      .select()
      .from(payrollRuns)
      .where(eq(payrollRuns.id, runId))
      .for('update');
    if (!run || (m.companyIds && !m.companyIds.includes(run.companyId)))
      throw runNotFound();
    if (run.kind === 'decimo')
      throw new ConflictException({
        code: 'NOVELTIES_NOT_ALLOWED',
        message:
          'La planilla de décimo no lleva novedades: regístralas en la planilla regular.',
      });
    const locked = LOCKED_MESSAGE[run.status];
    if (locked)
      throw new ConflictException({
        code: 'NOVELTIES_LOCKED',
        message: locked,
      });
    return run;
  }

  private async find(tx: Tx, run: RunRow, noveltyId: string) {
    const [novelty] = await tx
      .select()
      .from(payrollNovelties)
      .where(
        and(
          eq(payrollNovelties.id, noveltyId),
          eq(payrollNovelties.payrollRunId, run.id),
        ),
      );
    if (!novelty)
      throw new NotFoundException({
        code: 'NOVELTY_NOT_FOUND',
        message: 'No encontramos esa novedad en la planilla.',
      });
    return novelty;
  }

  /**
   * The employee is in the run's period and, for overtime, the day falls in
   * the run's window (FR-CIC-14) while the employee worked there.
   */
  private async assertInPeriod(tx: Tx, run: RunRow, input: NoveltyInput) {
    const staff = await staffInPeriod(tx, run);
    const employee = staff.find((e) => e.id === input.employeeId);
    if (!employee)
      throw fieldError(
        'employeeId',
        'Este colaborador no está en la planilla de este período.',
      );
    if (input.adjustsRunId)
      await this.assertAdjusts(tx, run, input, input.adjustsRunId);
    const day = input.workDate;
    if (!day) return;
    const window = await noveltyWindow(tx, run);
    if (day < window.from || day > window.to)
      throw fieldError(
        'workDate',
        `Esta planilla lleva las horas extra del ${shortDate(window.from)} al ${shortDate(window.to)}.`,
      );
    if (day < employee.hireDate)
      throw fieldError(
        'workDate',
        `Ingresó el ${shortDate(employee.hireDate)}: elige un día desde esa fecha.`,
      );
    if (employee.terminationDate && day > employee.terminationDate)
      throw fieldError(
        'workDate',
        `Salió el ${shortDate(employee.terminationDate)}: elige un día hasta esa fecha.`,
      );
  }

  /**
   * An adjustment corrects an earlier approved regular run that paid the
   * employee, and never takes back more than it paid (FR-CIC-11).
   */
  private async assertAdjusts(
    tx: Tx,
    run: RunRow,
    input: NoveltyInput,
    originalId: string,
  ) {
    const originals = await adjustableRuns(tx, run);
    if (!originals.some((r) => r.id === originalId))
      throw fieldError(
        'adjustsRunId',
        'Elige una planilla regular ya aprobada, de un período anterior.',
      );
    const [paid] = await tx
      .select({ gross: payrollLines.gross })
      .from(payrollLines)
      .where(
        and(
          eq(payrollLines.payrollRunId, originalId),
          eq(payrollLines.employeeId, input.employeeId),
        ),
      );
    if (!paid)
      throw fieldError(
        'adjustsRunId',
        'Este colaborador no está en esa planilla.',
      );
    if (
      input.kind === 'ajuste_salario_de_mas' &&
      Number(input.amount) > Number(paid.gross)
    )
      throw fieldError(
        'amount',
        `Esa planilla le pagó B/. ${fmtAmount(paid.gross)}: usa ese monto o menos.`,
      );
  }
}
