import {
  BadRequestException,
  Body,
  type CallHandler,
  Controller,
  Delete,
  type ExecutionContext,
  Get,
  HttpCode,
  Injectable,
  type NestInterceptor,
  Param,
  ParseUUIDPipe,
  Patch,
  PayloadTooLargeException,
  Post,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { catchError, type Observable, throwError } from 'rxjs';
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
import { MAX_LOGO_BYTES } from './logo-image';

/**
 * Multer stops reading a little past the limit, so a huge file is not held in
 * memory; the service gives the precise 1 MB message.
 */
const LogoFile = FileInterceptor('logo', {
  limits: { fileSize: MAX_LOGO_BYTES + 1, files: 1 },
});

/** Multer's «File too large» (English) as the API's field error. */
@Injectable()
class LogoTooLarge implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next
      .handle()
      .pipe(
        catchError((err: unknown) =>
          throwError(() =>
            err instanceof PayloadTooLargeException ? logoTooLarge() : err,
          ),
        ),
      );
  }
}

function logoTooLarge() {
  return new BadRequestException({
    code: 'VALIDATION_FAILED',
    message: 'Revisa los datos marcados.',
    fields: { logo: 'El logo pesa más de 1 MB. Usa uno más liviano.' },
  });
}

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

  /** Archives the company: read-only and out of the selector (FR-EMP-13). */
  @Post(':companyId/archive')
  @HttpCode(200)
  @RequirePermission('empresas.gestionar')
  async archive(
    @Ctx() ctx: RequestContext,
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
  ) {
    const { changed, after } = await this.companies.archive(
      tenantOf(ctx),
      companyId,
    );
    if (changed) {
      this.audit.record(ctx, {
        action: 'company.archive',
        entityType: 'company',
        entityId: companyId,
        before: { archivedAt: null },
        after: { archivedAt: after.archivedAt },
      });
    }
    return after;
  }

  @Post(':companyId/unarchive')
  @HttpCode(200)
  @RequirePermission('empresas.gestionar')
  async unarchive(
    @Ctx() ctx: RequestContext,
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
  ) {
    const { changed, after } = await this.companies.unarchive(
      tenantOf(ctx),
      companyId,
    );
    if (changed) {
      this.audit.record(ctx, {
        action: 'company.unarchive',
        entityType: 'company',
        entityId: companyId,
        after: { archivedAt: null },
      });
    }
    return after;
  }

  /** The logo's bytes (FR-EMP-12). The URL changes with each logo, so it caches. */
  @Get(':companyId/logo')
  @RequirePermission('empresas.ver')
  async logo(
    @Ctx() ctx: RequestContext,
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
  ) {
    const { bytes, contentType } = await this.companies.logo(
      tenantOf(ctx),
      companyId,
    );
    return new StreamableFile(bytes, {
      type: contentType,
      disposition: 'inline',
      length: bytes.length,
    });
  }

  @Post(':companyId/logo')
  @HttpCode(200)
  @RequirePermission('empresas.gestionar')
  @UseInterceptors(LogoTooLarge, LogoFile)
  async uploadLogo(
    @Ctx() ctx: RequestContext,
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    if (!file?.buffer?.length) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Revisa los datos marcados.',
        fields: { logo: 'Elige una imagen PNG, JPG o WebP.' },
      });
    }
    const { before, after } = await this.companies.setLogo(
      tenantOf(ctx),
      companyId,
      file.buffer,
    );
    this.audit.record(ctx, {
      action: 'company.logo_update',
      entityType: 'company',
      entityId: companyId,
      before: { logo: before },
      after: { logo: after.logoVersion, bytes: file.buffer.length },
    });
    return after;
  }

  @Delete(':companyId/logo')
  @RequirePermission('empresas.gestionar')
  async removeLogo(
    @Ctx() ctx: RequestContext,
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
  ) {
    const { before, after } = await this.companies.removeLogo(
      tenantOf(ctx),
      companyId,
    );
    if (before) {
      this.audit.record(ctx, {
        action: 'company.logo_remove',
        entityType: 'company',
        entityId: companyId,
        before: { logo: before },
        after: { logo: null },
      });
    }
    return after;
  }
}
