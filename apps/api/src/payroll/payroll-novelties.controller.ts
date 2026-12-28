import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  Ctx,
  RequirePermission,
  type RequestContext,
  tenantOf,
} from '../auth/request-context';
import { AuditService } from '../common/audit.service';
import { ZodPipe } from '../common/zod.pipe';
import { type NoveltyInput, noveltySchema } from './payroll-novelties.schemas';
import {
  type NoveltyChange,
  PayrollNoveltiesService,
} from './payroll-novelties.service';

const uuid = new ParseUUIDPipe();

type NoveltyRow = NoveltyChange['novelty'];

/** What the audit keeps of a novedad. */
function snapshot(n: NoveltyRow) {
  return {
    payrollRunId: n.payrollRunId,
    employeeId: n.employeeId,
    kind: n.kind,
    workDate: n.workDate,
    overtimeKind: n.overtimeKind,
    hours: n.hours,
    amount: n.amount,
    adjustsRunId: n.adjustsRunId,
    description: n.description,
  };
}

/** The response: the novedad and what happened to its run. */
function view({ novelty, reopened, runStatus }: NoveltyChange) {
  return { ...snapshot(novelty), id: novelty.id, reopened, runStatus };
}

@Controller('payroll-runs/:runId/novelties')
export class PayrollNoveltiesController {
  constructor(
    private readonly novelties: PayrollNoveltiesService,
    private readonly audit: AuditService,
  ) {}

  @Post()
  @RequirePermission('planilla.preparar')
  async create(
    @Ctx() ctx: RequestContext,
    @Param('runId', uuid) runId: string,
    @Body(new ZodPipe(noveltySchema)) body: NoveltyInput,
  ) {
    const change = await this.novelties.create(
      tenantOf(ctx),
      ctx.user.id,
      runId,
      body,
    );
    this.record(ctx, 'payroll_novelty.create', change);
    return view(change);
  }

  @Put(':noveltyId')
  @RequirePermission('planilla.preparar')
  async update(
    @Ctx() ctx: RequestContext,
    @Param('runId', uuid) runId: string,
    @Param('noveltyId', uuid) noveltyId: string,
    @Body(new ZodPipe(noveltySchema)) body: NoveltyInput,
  ) {
    const change = await this.novelties.update(
      tenantOf(ctx),
      runId,
      noveltyId,
      body,
    );
    this.record(ctx, 'payroll_novelty.update', change);
    return view(change);
  }

  @Delete(':noveltyId')
  @HttpCode(200)
  @RequirePermission('planilla.preparar')
  async remove(
    @Ctx() ctx: RequestContext,
    @Param('runId', uuid) runId: string,
    @Param('noveltyId', uuid) noveltyId: string,
  ) {
    const change = await this.novelties.remove(tenantOf(ctx), runId, noveltyId);
    this.record(ctx, 'payroll_novelty.delete', change);
    return view(change);
  }

  private record(ctx: RequestContext, action: string, change: NoveltyChange) {
    const removed = action === 'payroll_novelty.delete';
    this.audit.record(ctx, {
      action,
      entityType: 'payroll_novelty',
      entityId: change.novelty.id,
      before: change.before ? snapshot(change.before) : undefined,
      after: removed
        ? { reopened: change.reopened }
        : { ...snapshot(change.novelty), reopened: change.reopened },
    });
  }
}
