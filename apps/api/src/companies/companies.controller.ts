import { Body, Controller, Get, Post } from '@nestjs/common';
import {
  Ctx,
  RequirePermission,
  type RequestContext,
  tenantOf,
} from '../auth/request-context';
import { AuditService } from '../common/audit.service';
import { ZodPipe } from '../common/zod.pipe';
import {
  type CreateCompanyInput,
  createCompanySchema,
} from './companies.schemas';
import { CompaniesService } from './companies.service';

@Controller('companies')
export class CompaniesController {
  constructor(
    private readonly companies: CompaniesService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission('empresas.ver')
  list(@Ctx() ctx: RequestContext) {
    return this.companies.list(tenantOf(ctx));
  }

  @Post()
  @RequirePermission('empresas.gestionar')
  async create(
    @Ctx() ctx: RequestContext,
    @Body(new ZodPipe(createCompanySchema)) body: CreateCompanyInput,
  ) {
    const company = await this.companies.create(tenantOf(ctx), body);
    this.audit.record(ctx, {
      action: 'company.create',
      entityType: 'company',
      entityId: company.id,
      after: body,
    });
    return company;
  }
}
