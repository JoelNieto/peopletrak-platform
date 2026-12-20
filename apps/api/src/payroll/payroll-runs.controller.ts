import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  Ctx,
  RequirePermission,
  type RequestContext,
  tenantOf,
} from '../auth/request-context';
import { AuditService } from '../common/audit.service';
import { ZodPipe } from '../common/zod.pipe';
import {
  type CreatePayrollRunInput,
  createPayrollRunSchema,
  type ListPayrollRunsQuery,
  listPayrollRunsQuery,
  type MarkPaidInput,
  markPaidSchema,
  type ReturnPayrollRunInput,
  returnPayrollRunSchema,
} from './payroll-runs.schemas';
import {
  type PayrollRunSummary,
  PayrollRunsService,
} from './payroll-runs.service';

const uuid = new ParseUUIDPipe();

/** Audit snapshot of a run: what changed, never the lines' full results. */
function snapshot(run: PayrollRunSummary) {
  return {
    companyId: run.companyId,
    periodStart: run.periodStart,
    periodEnd: run.periodEnd,
    payDate: run.payDate,
    status: run.status,
    employeeCount: run.employeeCount,
    totals: run.totals,
    tableVersions: run.tableVersions,
  };
}

@Controller('companies/:companyId/payroll-runs')
export class CompanyPayrollRunsController {
  constructor(
    private readonly runs: PayrollRunsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission('reportes.ver')
  list(
    @Ctx() ctx: RequestContext,
    @Param('companyId', uuid) companyId: string,
    @Query(new ZodPipe(listPayrollRunsQuery)) query: ListPayrollRunsQuery,
  ) {
    return this.runs.list(tenantOf(ctx), companyId, query);
  }

  @Post()
  @RequirePermission('planilla.preparar')
  async create(
    @Ctx() ctx: RequestContext,
    @Param('companyId', uuid) companyId: string,
    @Body(new ZodPipe(createPayrollRunSchema)) body: CreatePayrollRunInput,
  ) {
    const run = await this.runs.create(
      tenantOf(ctx),
      ctx.user.id,
      companyId,
      body,
    );
    this.audit.record(ctx, {
      action: 'payroll_run.create',
      entityType: 'payroll_run',
      entityId: run.id,
      after: snapshot(run),
    });
    return run;
  }
}

@Controller('payroll-runs/:runId')
export class PayrollRunsController {
  constructor(
    private readonly runs: PayrollRunsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission('reportes.ver')
  get(@Ctx() ctx: RequestContext, @Param('runId', uuid) runId: string) {
    return this.runs.get(tenantOf(ctx), runId);
  }

  @Post('calculate')
  @HttpCode(200)
  @RequirePermission('planilla.preparar')
  async calculate(
    @Ctx() ctx: RequestContext,
    @Param('runId', uuid) runId: string,
  ) {
    const run = await this.runs.calculate(tenantOf(ctx), ctx.user.id, runId);
    this.audit.record(ctx, {
      action: 'payroll_run.calculate',
      entityType: 'payroll_run',
      entityId: run.id,
      after: snapshot(run),
    });
    return run;
  }

  @Post('submit')
  @HttpCode(200)
  @RequirePermission('planilla.preparar')
  async submit(
    @Ctx() ctx: RequestContext,
    @Param('runId', uuid) runId: string,
  ) {
    const { previousStatus, ...run } = await this.runs.submit(
      tenantOf(ctx),
      ctx.user.id,
      runId,
    );
    this.audit.record(ctx, {
      action: 'payroll_run.submit',
      entityType: 'payroll_run',
      entityId: run.id,
      before: { status: previousStatus },
      after: snapshot(run),
    });
    return run;
  }

  @Post('return')
  @HttpCode(200)
  @RequirePermission('planilla.aprobar')
  async returnToDraft(
    @Ctx() ctx: RequestContext,
    @Param('runId', uuid) runId: string,
    @Body(new ZodPipe(returnPayrollRunSchema)) body: ReturnPayrollRunInput,
  ) {
    const { previousStatus, ...run } = await this.runs.returnToDraft(
      tenantOf(ctx),
      ctx.user.id,
      runId,
      body,
    );
    this.audit.record(ctx, {
      action: 'payroll_run.return',
      entityType: 'payroll_run',
      entityId: run.id,
      before: { status: previousStatus },
      after: snapshot(run),
      reason: body.comment,
    });
    return run;
  }

  @Post('approve')
  @HttpCode(200)
  @RequirePermission('planilla.aprobar')
  async approve(
    @Ctx() ctx: RequestContext,
    @Param('runId', uuid) runId: string,
  ) {
    const { previousStatus, ...run } = await this.runs.approve(
      tenantOf(ctx),
      ctx.user.id,
      runId,
    );
    this.audit.record(ctx, {
      action: 'payroll_run.approve',
      entityType: 'payroll_run',
      entityId: run.id,
      before: { status: previousStatus },
      // RN-CIC-04: allowed, but recorded, when the approver also calculated it.
      after: {
        ...snapshot(run),
        approverCalculated: run.calculatedBy === ctx.user.id,
      },
    });
    return run;
  }

  @Post('pay')
  @HttpCode(200)
  @RequirePermission('planilla.aprobar')
  async markPaid(
    @Ctx() ctx: RequestContext,
    @Param('runId', uuid) runId: string,
    @Body(new ZodPipe(markPaidSchema)) body: MarkPaidInput,
  ) {
    const { previousStatus, ...run } = await this.runs.markPaid(
      tenantOf(ctx),
      runId,
      body,
    );
    this.audit.record(ctx, {
      action: 'payroll_run.mark_paid',
      entityType: 'payroll_run',
      entityId: run.id,
      before: { status: previousStatus },
      after: { ...snapshot(run), paidAt: run.paidAt },
    });
    return run;
  }

  @Delete()
  @HttpCode(204)
  @RequirePermission('planilla.preparar')
  async remove(
    @Ctx() ctx: RequestContext,
    @Param('runId', uuid) runId: string,
  ) {
    const run = await this.runs.remove(tenantOf(ctx), runId);
    this.audit.record(ctx, {
      action: 'payroll_run.delete',
      entityType: 'payroll_run',
      entityId: run.id,
      before: {
        companyId: run.companyId,
        periodStart: run.periodStart,
        periodEnd: run.periodEnd,
        status: run.status,
      },
    });
  }
}
