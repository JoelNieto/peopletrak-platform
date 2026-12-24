import { ConflictException } from '@nestjs/common';
import {
  Dec,
  type PayslipResult,
  type RecurringDeduction,
} from '@peopletrak/payroll-engine';
import {
  payrollLines,
  recurringDeductionMovements,
  recurringDeductions,
  type Tx,
} from '@peopletrak/db';
import { and, asc, eq, inArray, lte } from 'drizzle-orm';

type RunRef = { id: string; organizationId: string; periodEnd: string };

const KIND = {
  prestamo: { code: 'PRESTAMO', label: 'Préstamo' },
  acreedor: { code: 'ACREEDOR', label: 'Acreedor' },
  descuento_recurrente: {
    code: 'DESCUENTO_RECURRENTE',
    label: 'Descuento recurrente',
  },
} as const;

/** What the payslip calls it: «Préstamo · Caja de Ahorros». */
export function deductionLabel(d: {
  kind: keyof typeof KIND;
  creditor: string | null;
  description: string;
}): string {
  return `${KIND[d.kind].label} · ${d.creditor ?? d.description}`;
}

/**
 * The active loans and recurring deductions each employee owes in a regular
 * run: started by the period end, oldest first and then by id, so the order
 * in which they are capped is always the same (RN-NOV-08).
 */
export async function recurringDeductionsFor(
  tx: Tx,
  run: RunRef,
  employeeIds: string[],
): Promise<Map<string, RecurringDeduction[]>> {
  const byEmployee = new Map<string, RecurringDeduction[]>();
  if (employeeIds.length === 0) return byEmployee;
  const rows = await tx
    .select()
    .from(recurringDeductions)
    .where(
      and(
        inArray(recurringDeductions.employeeId, employeeIds),
        eq(recurringDeductions.status, 'activo'),
        lte(recurringDeductions.startDate, run.periodEnd),
      ),
    )
    .orderBy(asc(recurringDeductions.startDate), asc(recurringDeductions.id));
  for (const d of rows) {
    byEmployee.set(d.employeeId, [
      ...(byEmployee.get(d.employeeId) ?? []),
      {
        id: d.id,
        code: KIND[d.kind].code,
        label: deductionLabel(d),
        installment: d.installment,
        balance: d.balance,
      },
    ]);
  }
  return byEmployee;
}

/**
 * On approval, takes each cuota off its saldo and records the movement
 * (FR-NOV-02). Runs inside the approval transaction, with the run locked.
 *
 * The saldo of a deduction is shared by every run of the company, so before
 * touching it this checks it is still what the run was calculated with. If
 * another run was approved first, or the deduction was closed, the amounts on
 * the payslips are stale: the approval is refused and the run must be
 * calculated again. Safe to repeat: a run takes from a deduction only once.
 */
export async function settleRecurringDeductions(
  tx: Tx,
  run: RunRef,
): Promise<void> {
  const lines = await tx
    .select({ result: payrollLines.result })
    .from(payrollLines)
    .where(eq(payrollLines.payrollRunId, run.id));
  const taken = lines.flatMap((l) =>
    (l.result as PayslipResult).lines.flatMap((x) =>
      x.deduction ? [{ amount: x.amount, ...x.deduction }] : [],
    ),
  );
  if (taken.length === 0) return;

  const current = await tx
    .select()
    .from(recurringDeductions)
    .where(
      inArray(
        recurringDeductions.id,
        taken.map((t) => t.id),
      ),
    )
    .orderBy(asc(recurringDeductions.id))
    .for('update');
  const byId = new Map(current.map((d) => [d.id, d]));
  const stale = taken.some((t) => {
    const d = byId.get(t.id);
    return (
      !d ||
      d.status !== 'activo' ||
      !Dec.of(d.balance).sub(t.balanceBefore).isZero() ||
      Dec.of(d.balance).lt(t.amount)
    );
  });
  if (stale)
    throw new ConflictException({
      code: 'RECURRING_DEDUCTIONS_CHANGED',
      message:
        'Los saldos de préstamos o descuentos cambiaron desde que se calculó la planilla: se aprobó otra planilla antes o se cerró un descuento. Devuélvela a borrador y vuelve a calcularla.',
    });

  for (const t of taken) {
    const [moved] = await tx
      .insert(recurringDeductionMovements)
      .values({
        organizationId: run.organizationId,
        deductionId: t.id,
        payrollRunId: run.id,
        amount: t.amount,
        balanceAfter: t.balanceAfter,
      })
      .onConflictDoNothing()
      .returning({ id: recurringDeductionMovements.id });
    if (!moved) continue;
    await tx
      .update(recurringDeductions)
      .set({
        balance: t.balanceAfter,
        status: Dec.of(t.balanceAfter).isZero() ? 'pagado' : 'activo',
        updatedAt: new Date(),
      })
      .where(eq(recurringDeductions.id, t.id));
  }
}
