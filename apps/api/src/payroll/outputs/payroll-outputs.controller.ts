import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  StreamableFile,
} from '@nestjs/common';
import {
  Ctx,
  RequirePermission,
  type RequestContext,
  tenantOf,
} from '../../auth/request-context';
import { AuditService } from '../../common/audit.service';
import {
  type OutputFile,
  PayrollOutputsService,
} from './payroll-outputs.service';

const uuid = new ParseUUIDPipe();

function download(file: OutputFile): StreamableFile {
  return new StreamableFile(file.bytes, {
    type: file.contentType,
    disposition: `attachment; filename="${file.fileName}"`,
    length: file.bytes.length,
  });
}

/** Payslips and the ACH file of an approved run (FRD-08). */
@Controller('payroll-runs/:runId')
export class PayrollOutputsController {
  constructor(
    private readonly outputs: PayrollOutputsService,
    private readonly audit: AuditService,
  ) {}

  /** Every payslip in a ZIP (FR-COM-03). */
  @Get('payslips')
  @RequirePermission('reportes.ver')
  async payslips(
    @Ctx() ctx: RequestContext,
    @Param('runId', uuid) runId: string,
  ) {
    return download(await this.outputs.payslipsZip(tenantOf(ctx), runId));
  }

  /** One employee's payslip (FR-COM-01). */
  @Get('payslips/:employeeId')
  @RequirePermission('reportes.ver')
  async payslip(
    @Ctx() ctx: RequestContext,
    @Param('runId', uuid) runId: string,
    @Param('employeeId', uuid) employeeId: string,
  ) {
    return download(
      await this.outputs.payslip(tenantOf(ctx), runId, employeeId),
    );
  }

  /**
   * The ACH file: full account numbers, so only who approves runs, and every
   * download audited with the file's hash (FR-REP-02).
   */
  @Get('ach')
  @RequirePermission('planilla.aprobar')
  async ach(@Ctx() ctx: RequestContext, @Param('runId', uuid) runId: string) {
    const file = await this.outputs.ach(tenantOf(ctx), runId);
    this.audit.record(ctx, {
      action: 'payroll_run.ach_download',
      entityType: 'payroll_run',
      entityId: runId,
      after: {
        fileName: file.fileName,
        sha256: file.sha256,
        payments: file.count,
        total: file.total,
        layout: file.layout,
        routesVerified: this.outputs.achRoutesVerified,
      },
    });
    return download(file);
  }
}
