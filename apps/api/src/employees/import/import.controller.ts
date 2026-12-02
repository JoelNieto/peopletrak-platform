import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  Ctx,
  RequirePermission,
  type RequestContext,
  tenantOf,
} from '../../auth/request-context';
import { AuditService } from '../../common/audit.service';
import { CompaniesService } from '../../companies/companies.service';
import { MAX_IMPORT_BYTES } from './columns';
import { EmployeeImportService } from './import.service';
import { buildTemplate } from './template';

const upload = FileInterceptor('file', {
  limits: { fileSize: MAX_IMPORT_BYTES, files: 1 },
});
const companyId = new ParseUUIDPipe();

function requireFile(
  file: Express.Multer.File | undefined,
): Express.Multer.File {
  if (!file?.buffer?.length) {
    throw new BadRequestException({
      code: 'IMPORT_NO_FILE',
      message: 'Elige un archivo .xlsx o .csv.',
    });
  }
  return file;
}

@Controller('companies/:companyId/employees/import')
export class EmployeeImportController {
  constructor(
    private readonly imports: EmployeeImportService,
    private readonly companies: CompaniesService,
    private readonly audit: AuditService,
  ) {}

  @Get('template')
  @RequirePermission('colaboradores.gestionar')
  async template(
    @Ctx() ctx: RequestContext,
    @Param('companyId', companyId) id: string,
  ) {
    const company = (await this.companies.list(tenantOf(ctx))).find(
      (c) => c.id === id,
    );
    const file = await buildTemplate(company?.legalName ?? '');
    return new StreamableFile(file, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition:
        'attachment; filename="plantilla-colaboradores-peopletrak.xlsx"',
    });
  }

  /** Validates every row without saving anything. */
  @Post('preview')
  @RequirePermission('colaboradores.gestionar')
  @UseInterceptors(upload)
  preview(
    @Ctx() ctx: RequestContext,
    @Param('companyId', companyId) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    const f = requireFile(file);
    return this.imports.preview(tenantOf(ctx), id, f.buffer, f.originalname);
  }

  /** Re-validates the same file and imports the valid rows in one transaction. */
  @Post()
  @RequirePermission('colaboradores.gestionar')
  @UseInterceptors(upload)
  async commit(
    @Ctx() ctx: RequestContext,
    @Param('companyId', companyId) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    const f = requireFile(file);
    const result = await this.imports.commit(
      tenantOf(ctx),
      ctx.user.id,
      id,
      f.buffer,
      f.originalname,
    );
    this.audit.record(ctx, {
      action: 'employee.import',
      entityType: 'company',
      entityId: id,
      after: {
        file: f.originalname,
        imported: result.imported,
        skipped: result.errors.length,
      },
    });
    return result;
  }
}
