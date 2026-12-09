import {
  Body,
  Controller,
  Get,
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
  type CreateEmployeeInput,
  createEmployeeSchema,
  type ListEmployeesQuery,
  listEmployeesQuery,
  type SalaryChangeInput,
  salaryChangeSchema,
} from './employees.schemas';
import { EmployeesService } from './employees.service';
import { SalaryService } from './salary.service';

const companyId = new ParseUUIDPipe();
const uuid = companyId;

@Controller('companies/:companyId/employees')
export class EmployeesController {
  constructor(
    private readonly employees: EmployeesService,
    private readonly salaries: SalaryService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission('colaboradores.ver')
  list(
    @Ctx() ctx: RequestContext,
    @Param('companyId', companyId) id: string,
    @Query(new ZodPipe(listEmployeesQuery)) query: ListEmployeesQuery,
  ) {
    return this.employees.list(tenantOf(ctx), id, query);
  }

  @Post()
  @RequirePermission('colaboradores.gestionar')
  async create(
    @Ctx() ctx: RequestContext,
    @Param('companyId', companyId) id: string,
    @Body(new ZodPipe(createEmployeeSchema)) body: CreateEmployeeInput,
  ) {
    const employee = await this.employees.create(
      tenantOf(ctx),
      ctx.user.id,
      id,
      body,
    );
    this.audit.record(ctx, {
      action: 'employee.create',
      entityType: 'employee',
      entityId: employee.id,
      // Never the raw cédula or account: only what a listing shows.
      after: { ...employee, companyId: id },
    });
    return employee;
  }

  @Get(':employeeId/salary-history')
  @RequirePermission('salarios.ver')
  salaryHistory(
    @Ctx() ctx: RequestContext,
    @Param('companyId', companyId) id: string,
    @Param('employeeId', uuid) employeeId: string,
  ) {
    return this.salaries.history(tenantOf(ctx), id, employeeId);
  }

  @Post(':employeeId/salary-changes')
  @RequirePermission('colaboradores.gestionar')
  async changeSalary(
    @Ctx() ctx: RequestContext,
    @Param('companyId', companyId) id: string,
    @Param('employeeId', uuid) employeeId: string,
    @Body(new ZodPipe(salaryChangeSchema)) body: SalaryChangeInput,
  ) {
    const result = await this.salaries.change(
      tenantOf(ctx),
      ctx.user.id,
      id,
      employeeId,
      body,
    );
    this.audit.record(ctx, {
      action: 'employee.salary_change',
      entityType: 'employee',
      entityId: employeeId,
      after: { ...result.entry, reopenedRunIds: result.reopenedRunIds },
      reason: body.reason,
    });
    return result;
  }
}
