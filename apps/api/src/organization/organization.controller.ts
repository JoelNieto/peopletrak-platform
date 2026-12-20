import { Body, Controller, Get, Patch } from '@nestjs/common';
import {
  Ctx,
  RequirePermission,
  type RequestContext,
  tenantOf,
} from '../auth/request-context';
import {
  type UpdateOrganizationInput,
  updateOrganizationSchema,
} from '../companies/companies.schemas';
import { AuditService } from '../common/audit.service';
import { ZodPipe } from '../common/zod.pipe';
import { OrganizationService } from './organization.service';

@Controller('organization')
export class OrganizationController {
  constructor(
    private readonly organization: OrganizationService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission('organizacion.gestionar')
  get(@Ctx() ctx: RequestContext) {
    return this.organization.get(tenantOf(ctx));
  }

  @Patch()
  @RequirePermission('organizacion.gestionar')
  async rename(
    @Ctx() ctx: RequestContext,
    @Body(new ZodPipe(updateOrganizationSchema)) body: UpdateOrganizationInput,
  ) {
    const { before, after } = await this.organization.rename(
      tenantOf(ctx),
      body,
    );
    this.audit.record(ctx, {
      action: 'organization.update',
      entityType: 'organization',
      entityId: after.id,
      before: { name: before.name },
      after: { name: after.name },
    });
    return after;
  }
}
