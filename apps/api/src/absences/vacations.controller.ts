import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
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
  type VacationCalendarQuery,
  vacationCalendarQuery,
  type VacationOpeningInput,
  vacationOpeningSchema,
} from './vacations.schemas';
import { VacationsService } from './vacations.service';

const uuid = new ParseUUIDPipe();

/**
 * Vacation balances and calendar of a company (FRD-06, FR-VAC-02 to 08).
 * Vacations themselves are registered and approved as absences.
 */
@Controller('companies/:companyId/vacations')
export class VacationsController {
  constructor(
    private readonly vacations: VacationsService,
    private readonly audit: AuditService,
  ) {}

  @Get('balances')
  @RequirePermission('colaboradores.ver')
  balances(
    @Ctx() ctx: RequestContext,
    @Param('companyId', uuid) companyId: string,
  ) {
    return this.vacations.balances(tenantOf(ctx), companyId);
  }

  @Get('calendar')
  @RequirePermission('colaboradores.ver')
  calendar(
    @Ctx() ctx: RequestContext,
    @Param('companyId', uuid) companyId: string,
    @Query(new ZodPipe(vacationCalendarQuery)) query: VacationCalendarQuery,
  ) {
    return this.vacations.calendar(tenantOf(ctx), companyId, query.month);
  }

  @Put('balances/:employeeId/opening')
  @RequirePermission('colaboradores.gestionar')
  async setOpening(
    @Ctx() ctx: RequestContext,
    @Param('companyId', uuid) companyId: string,
    @Param('employeeId', uuid) employeeId: string,
    @Body(new ZodPipe(vacationOpeningSchema)) body: VacationOpeningInput,
  ) {
    const { before, after } = await this.vacations.setOpening(
      tenantOf(ctx),
      companyId,
      employeeId,
      body,
    );
    this.audit.record(ctx, {
      action: 'employee.vacation_opening',
      entityType: 'employee',
      entityId: employeeId,
      before,
      after,
    });
    return after;
  }
}
