import {
  Controller,
  Get,
  Inject,
  Injectable,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import {
  type Database,
  employees,
  loadLegalTables,
  payrollLines,
  payrollRuns,
  withTenant,
} from '@peopletrak/db';
import {
  Dec,
  decimoComputable,
  decimoWindowFor,
  type PayslipResult,
  selectVersion,
} from '@peopletrak/payroll-engine';
import { and, asc, eq, gte, inArray, lte } from 'drizzle-orm';
import { z } from 'zod';
import {
  Ctx,
  RequirePermission,
  type RequestContext,
  tenantOf,
} from '../auth/request-context';
import type { MembershipContext } from '../auth/request-context';
import { todayInPanama } from '../common/dates';
import { ZodPipe } from '../common/zod.pipe';
import { assertCompanyAccess } from '../companies/companies.service';
import { DB } from '../db/db.module';
import { partidaWindow } from './decimo-runs';
import { periodName } from './outputs/labels';

export const decimoProvisionQuery = z
  .object({
    year: z.coerce.number().int().min(2000).max(2100).optional(),
    partida: z.coerce
      .number()
      .refine((n) => n === 1 || n === 2 || n === 3, 'Elige la partida.')
      .transform((n) => n as 1 | 2 | 3)
      .optional(),
  })
  .refine((q) => (q.year === undefined) === (q.partida === undefined), {
    message: 'Indica el año y la partida, o ninguno.',
    path: ['partida'],
  });
export type DecimoProvisionQuery = z.infer<typeof decimoProvisionQuery>;

export interface DecimoProvisionRow {
  employeeId: string;
  firstName: string;
  lastName: string;
  position: string;
  /** `AAAA-MM` → provision of the runs ending that month (earnings ÷ 12). */
  byMonth: Record<string, string>;
  earnings: string;
  provision: string;
}

export interface DecimoProvision {
  year: number;
  partida: 1 | 2 | 3;
  start: string;
  end: string;
  payDate: string;
  /** Months of the window, `AAAA-MM`, oldest first. */
  months: string[];
  employees: DecimoProvisionRow[];
  totals: {
    byMonth: Record<string, string>;
    earnings: string;
    provision: string;
  };
  /** Runs of the window not approved yet: their earnings are not counted. */
  openRuns: string[];
  /** The partida's décimo run, once created. */
  decimoRun: { id: string; status: string } | null;
}

/** `2026-12-16`…`2027-04-15` → `2026-12`, `2027-01`, …, `2027-04`. */
function monthsOf(start: string, end: string): string[] {
  const months: string[] = [];
  let [y, m] = start.split('-').map(Number);
  const last = end.slice(0, 7);
  for (;;) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    months.push(key);
    if (key >= last) return months;
    m = m === 12 ? 1 : m + 1;
    if (m === 1) y++;
  }
}

/**
 * The décimo accrued so far in a partida (FR-DTM-03): each employee's
 * computable earnings in the approved or paid regular runs ending inside the
 * window, ÷ 12, by the month the run ends. The same base the décimo run pays
 * on (FR-DTM-02, #33), so the liability shown is what will be paid.
 */
@Injectable()
export class DecimoProvisionService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async provision(
    m: MembershipContext,
    companyId: string,
    query: DecimoProvisionQuery,
  ): Promise<DecimoProvision> {
    const tables = await loadLegalTables(this.db);
    const window =
      query.year && query.partida
        ? partidaWindow(tables, query.year, query.partida)
        : (() => {
            const today = todayInPanama();
            const table = selectVersion(
              'decimo',
              tables.decimo,
              `${today.slice(0, 4)}-01-01`,
            );
            return decimoWindowFor(today, table.data);
          })();

    return withTenant(this.db, m.organizationId, async (tx) => {
      await assertCompanyAccess(tx, m, companyId);
      const runs = await tx
        .select({
          id: payrollRuns.id,
          kind: payrollRuns.kind,
          status: payrollRuns.status,
          frequency: payrollRuns.frequency,
          periodStart: payrollRuns.periodStart,
          periodEnd: payrollRuns.periodEnd,
        })
        .from(payrollRuns)
        .where(
          and(
            eq(payrollRuns.companyId, companyId),
            gte(payrollRuns.periodEnd, window.from),
            lte(payrollRuns.periodEnd, window.to),
          ),
        )
        .orderBy(asc(payrollRuns.periodStart));
      const regular = runs.filter((r) => r.kind === 'regular');
      const closed = regular.filter(
        (r) => r.status === 'aprobada' || r.status === 'pagada',
      );
      const decimoRun = runs.find(
        (r) => r.kind === 'decimo' && r.periodStart === window.from,
      );

      const lines = closed.length
        ? await tx
            .select({
              runId: payrollLines.payrollRunId,
              employeeId: payrollLines.employeeId,
              result: payrollLines.result,
              firstName: employees.firstName,
              lastName: employees.lastName,
              position: employees.position,
            })
            .from(payrollLines)
            .innerJoin(employees, eq(employees.id, payrollLines.employeeId))
            .where(
              inArray(
                payrollLines.payrollRunId,
                closed.map((r) => r.id),
              ),
            )
            .orderBy(asc(employees.lastName), asc(employees.firstName))
        : [];

      const monthOf = new Map(
        closed.map((r) => [r.id, r.periodEnd.slice(0, 7)]),
      );
      const months = monthsOf(window.from, window.to);
      const people = new Map<
        string,
        {
          row: Omit<DecimoProvisionRow, 'byMonth' | 'earnings' | 'provision'>;
          byMonth: Map<string, Dec>;
        }
      >();
      for (const l of lines) {
        const entry = people.get(l.employeeId) ?? {
          row: {
            employeeId: l.employeeId,
            firstName: l.firstName,
            lastName: l.lastName,
            position: l.position,
          },
          byMonth: new Map<string, Dec>(),
        };
        const month = monthOf.get(l.runId) as string;
        entry.byMonth.set(
          month,
          (entry.byMonth.get(month) ?? Dec.ZERO).add(
            decimoComputable(l.result as PayslipResult),
          ),
        );
        people.set(l.employeeId, entry);
      }

      const divisor = selectVersion(
        'decimo',
        tables.decimo,
        `${window.year}-01-01`,
      ).data.divisor;
      const twelfth = (d: Dec) => d.div(divisor).round2().toFixed2();
      const totalByMonth = new Map<string, Dec>();
      let totalEarnings = Dec.ZERO;
      const rows: DecimoProvisionRow[] = [...people.values()].map(
        ({ row, byMonth }) => {
          const earnings = Dec.sum([...byMonth.values()]);
          totalEarnings = totalEarnings.add(earnings);
          for (const [k, v] of byMonth)
            totalByMonth.set(k, (totalByMonth.get(k) ?? Dec.ZERO).add(v));
          return {
            ...row,
            byMonth: Object.fromEntries(
              [...byMonth].map(([k, v]) => [k, twelfth(v)]),
            ),
            earnings: earnings.toFixed2(),
            provision: twelfth(earnings),
          };
        },
      );

      return {
        year: window.year,
        partida: window.partida,
        start: window.from,
        end: window.to,
        payDate: window.payDate,
        months,
        employees: rows,
        totals: {
          byMonth: Object.fromEntries(
            [...totalByMonth].map(([k, v]) => [k, twelfth(v)]),
          ),
          earnings: totalEarnings.toFixed2(),
          // Each employee's décimo is rounded on its own: the total adds them.
          provision: Dec.sum(rows.map((r) => r.provision)).toFixed2(),
        },
        openRuns: regular
          .filter((r) => r.status !== 'aprobada' && r.status !== 'pagada')
          .map((r) => periodName(r.frequency, r.periodStart)),
        decimoRun: decimoRun
          ? { id: decimoRun.id, status: decimoRun.status }
          : null,
      };
    });
  }
}

@Controller('companies/:companyId/decimo-provision')
export class DecimoProvisionController {
  constructor(private readonly service: DecimoProvisionService) {}

  /** The décimo accrued in a partida, the current one by default (FR-DTM-03). */
  @Get()
  @RequirePermission('reportes.ver')
  get(
    @Ctx() ctx: RequestContext,
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Query(new ZodPipe(decimoProvisionQuery)) query: DecimoProvisionQuery,
  ) {
    return this.service.provision(tenantOf(ctx), companyId, query);
  }
}
