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
  type CreateCompanyInput,
  createCompanySchema,
  type UpdateCompanyInput,
  updateCompanySchema,
} from './companies.schemas';
import { type CompanyDetail, CompaniesService } from './companies.service';

/** What the audit keeps: the company's data with the account masked, without counts. */
function snapshot(c: CompanyDetail) {
  return {
    legalName: c.legalName,
    ruc: c.ruc,
    dv: c.dv,
    cssEmployerNumber: c.cssEmployerNumber,
    economicActivity: c.economicActivity,
    riskRate: c.riskRate,
    payFrequency: c.payFrequency,
    address: c.address,
    phone: c.phone,
    contactEmail: c.contactEmail,
    bankCode: c.bankCode,
    bankAccountType: c.bankAccountType,
    bankAccount: c.bankAccount,
  };
}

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
    const { bankAccount, ...rest } = body;
    this.audit.record(ctx, {
      action: 'company.create',
      entityType: 'company',
      entityId: company.id,
      // Never the account number in the audit log.
      after: {
        ...rest,
        bankAccount: bankAccount
          ? '•••' + bankAccount.replace(/\D/g, '').slice(-4)
          : undefined,
      },
    });
    return company;
  }

  @Get(':companyId')
  @RequirePermission('empresas.ver')
  get(
    @Ctx() ctx: RequestContext,
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
  ) {
    return this.companies.get(tenantOf(ctx), companyId);
  }

  @Patch(':companyId')
  @RequirePermission('empresas.gestionar')
  async update(
    @Ctx() ctx: RequestContext,
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Body(new ZodPipe(updateCompanySchema)) body: UpdateCompanyInput,
  ) {
    const { before, after } = await this.companies.update(
      tenantOf(ctx),
      companyId,
      body,
    );
    this.audit.record(ctx, {
      action: 'company.update',
      entityType: 'company',
      entityId: companyId,
      before: snapshot(before),
      after: snapshot(after),
    });
    return after;
  }
}
