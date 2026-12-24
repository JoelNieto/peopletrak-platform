import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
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
  type CloseRecurringDeductionInput,
  closeRecurringDeductionSchema,
  type CreateRecurringDeductionInput,
  createRecurringDeductionSchema,
  type UpdateRecurringDeductionInput,
  updateRecurringDeductionSchema,
} from './recurring-deductions.schemas';
import {
  type DeductionChange,
  RecurringDeductionsService,
} from './recurring-deductions.service';

const uuid = new ParseUUIDPipe();

/** What the audit keeps of a deduction. */
function snapshot(d: {
  employeeId: string;
  kind: string;
  creditor: string | null;
  description: string;
  installment: string;
  originalAmount: string;
  balance: string;
  startDate: string;
  status: string;
}) {
  return {
    employeeId: d.employeeId,
    kind: d.kind,
    creditor: d.creditor,
    description: d.description,
    installment: d.installment,
    originalAmount: d.originalAmount,
    balance: d.balance,
    startDate: d.startDate,
    status: d.status,
  };
}

/** Loans, creditors and recurring deductions of an employee (FR-NOV-02). */
@Controller('companies/:companyId/employees/:employeeId/recurring-deductions')
export class RecurringDeductionsController {
  constructor(
    private readonly deductions: RecurringDeductionsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission('salarios.ver')
  list(
    @Ctx() ctx: RequestContext,
    @Param('companyId', uuid) companyId: string,
    @Param('employeeId', uuid) employeeId: string,
  ) {
    return this.deductions.list(tenantOf(ctx), companyId, employeeId);
  }

  @Post()
  @RequirePermission('colaboradores.gestionar')
  async create(
    @Ctx() ctx: RequestContext,
    @Param('companyId', uuid) companyId: string,
    @Param('employeeId', uuid) employeeId: string,
    @Body(new ZodPipe(createRecurringDeductionSchema))
    body: CreateRecurringDeductionInput,
  ) {
    const change = await this.deductions.create(
      tenantOf(ctx),
      ctx.user.id,
      companyId,
      employeeId,
      body,
    );
    this.record(ctx, 'recurring_deduction.create', change);
    return this.view(change);
  }

  @Patch(':deductionId')
  @RequirePermission('colaboradores.gestionar')
  async update(
    @Ctx() ctx: RequestContext,
    @Param('companyId', uuid) companyId: string,
    @Param('employeeId', uuid) employeeId: string,
    @Param('deductionId', uuid) deductionId: string,
    @Body(new ZodPipe(updateRecurringDeductionSchema))
    body: UpdateRecurringDeductionInput,
  ) {
    const change = await this.deductions.update(
      tenantOf(ctx),
      companyId,
      employeeId,
      deductionId,
      body,
    );
    this.record(ctx, 'recurring_deduction.update', change);
    return this.view(change);
  }

  @Post(':deductionId/close')
  @RequirePermission('colaboradores.gestionar')
  async close(
    @Ctx() ctx: RequestContext,
    @Param('companyId', uuid) companyId: string,
    @Param('employeeId', uuid) employeeId: string,
    @Param('deductionId', uuid) deductionId: string,
    @Body(new ZodPipe(closeRecurringDeductionSchema))
    body: CloseRecurringDeductionInput,
  ) {
    const change = await this.deductions.close(
      tenantOf(ctx),
      ctx.user.id,
      companyId,
      employeeId,
      deductionId,
      body,
    );
    this.record(ctx, 'recurring_deduction.close', change, body.reason);
    return this.view(change);
  }

  private view({ deduction, reopenedRunIds }: DeductionChange) {
    return { ...deduction, reopenedRunIds };
  }

  private record(
    ctx: RequestContext,
    action: string,
    { deduction, before, reopenedRunIds }: DeductionChange,
    reason?: string,
  ) {
    this.audit.record(ctx, {
      action,
      entityType: 'recurring_deduction',
      entityId: deduction.id,
      before: before ? snapshot(before) : undefined,
      after: { ...snapshot(deduction), reopenedRunIds },
      reason,
    });
  }
}
