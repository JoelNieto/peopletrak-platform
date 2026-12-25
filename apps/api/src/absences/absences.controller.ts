import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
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
  type CancelAbsenceInput,
  cancelAbsenceSchema,
  type CreateAbsenceInput,
  createAbsenceSchema,
  type EndAbsenceInput,
  endAbsenceSchema,
  type ListAbsencesQuery,
  listAbsencesQuery,
  type UpdateAbsenceInput,
  updateAbsenceSchema,
} from './absences.schemas';
import {
  type AbsenceChange,
  AbsencesService,
  type AbsenceView,
} from './absences.service';

const uuid = new ParseUUIDPipe();

/** What the audit keeps of an absence; notes and certificate may be health data. */
function snapshot(a: AbsenceView) {
  return {
    employeeId: a.employeeId,
    type: a.type,
    startDate: a.startDate,
    endDate: a.endDate,
    employerDays: a.employerDays,
    status: a.status,
  };
}

/** Absences of a company's employees (FRD-06, FR-AUS-01 to 06). */
@Controller('companies/:companyId/absences')
export class AbsencesController {
  constructor(
    private readonly absences: AbsencesService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission('colaboradores.ver')
  list(
    @Ctx() ctx: RequestContext,
    @Param('companyId', uuid) companyId: string,
    @Query(new ZodPipe(listAbsencesQuery)) query: ListAbsencesQuery,
  ) {
    return this.absences.list(tenantOf(ctx), companyId, query);
  }

  @Get('types')
  @RequirePermission('colaboradores.ver')
  types(
    @Ctx() ctx: RequestContext,
    @Param('companyId', uuid) companyId: string,
  ) {
    return this.absences.types(tenantOf(ctx), companyId);
  }

  @Get('staff')
  @RequirePermission('colaboradores.gestionar')
  staff(
    @Ctx() ctx: RequestContext,
    @Param('companyId', uuid) companyId: string,
  ) {
    return this.absences.staff(tenantOf(ctx), companyId);
  }

  @Post()
  @RequirePermission('colaboradores.gestionar')
  async create(
    @Ctx() ctx: RequestContext,
    @Param('companyId', uuid) companyId: string,
    @Body(new ZodPipe(createAbsenceSchema)) body: CreateAbsenceInput,
  ) {
    return this.done(
      ctx,
      'absence.create',
      await this.absences.create(tenantOf(ctx), ctx.user.id, companyId, body),
    );
  }

  @Patch(':absenceId')
  @RequirePermission('colaboradores.gestionar')
  async update(
    @Ctx() ctx: RequestContext,
    @Param('companyId', uuid) companyId: string,
    @Param('absenceId', uuid) absenceId: string,
    @Body(new ZodPipe(updateAbsenceSchema)) body: UpdateAbsenceInput,
  ) {
    return this.done(
      ctx,
      'absence.update',
      await this.absences.update(tenantOf(ctx), companyId, absenceId, body),
    );
  }

  @Post(':absenceId/approve')
  @HttpCode(200)
  @RequirePermission('colaboradores.gestionar')
  async approve(
    @Ctx() ctx: RequestContext,
    @Param('companyId', uuid) companyId: string,
    @Param('absenceId', uuid) absenceId: string,
  ) {
    return this.done(
      ctx,
      'absence.approve',
      await this.absences.approve(
        tenantOf(ctx),
        ctx.user.id,
        companyId,
        absenceId,
      ),
    );
  }

  @Post(':absenceId/end')
  @HttpCode(200)
  @RequirePermission('colaboradores.gestionar')
  async end(
    @Ctx() ctx: RequestContext,
    @Param('companyId', uuid) companyId: string,
    @Param('absenceId', uuid) absenceId: string,
    @Body(new ZodPipe(endAbsenceSchema)) body: EndAbsenceInput,
  ) {
    return this.done(
      ctx,
      'absence.end',
      await this.absences.end(tenantOf(ctx), companyId, absenceId, body),
    );
  }

  @Post(':absenceId/cancel')
  @HttpCode(200)
  @RequirePermission('colaboradores.gestionar')
  async cancel(
    @Ctx() ctx: RequestContext,
    @Param('companyId', uuid) companyId: string,
    @Param('absenceId', uuid) absenceId: string,
    @Body(new ZodPipe(cancelAbsenceSchema)) body: CancelAbsenceInput,
  ) {
    return this.done(
      ctx,
      'absence.cancel',
      await this.absences.cancel(
        tenantOf(ctx),
        ctx.user.id,
        companyId,
        absenceId,
        body,
      ),
      body.reason,
    );
  }

  /** Records the change in the audit log (FR-AUS-06) and returns the absence. */
  private done(
    ctx: RequestContext,
    action: string,
    { absence, before, reopenedRunIds }: AbsenceChange,
    reason?: string,
  ) {
    this.audit.record(ctx, {
      action,
      entityType: 'absence',
      entityId: absence.id,
      before: before ? snapshot(before) : undefined,
      after: { ...snapshot(absence), reopenedRunIds },
      reason,
    });
    return { ...absence, reopenedRunIds };
  }
}
