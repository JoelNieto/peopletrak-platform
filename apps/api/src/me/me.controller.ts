import {
  Body,
  ConflictException,
  Controller,
  Get,
  Inject,
  Post,
} from '@nestjs/common';
import { type Database, withScope } from '@peopletrak/db';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { MembershipsService } from '../auth/memberships.service';
import { ROLE_PERMISSIONS } from '../auth/permissions';
import { Ctx, type RequestContext } from '../auth/request-context';
import { AuditService } from '../common/audit.service';
import { ZodPipe } from '../common/zod.pipe';
import { DB } from '../db/db.module';

const createOrganizationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Escribe el nombre de tu organización.')
    .max(120),
});

@Controller()
export class MeController {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly memberships: MembershipsService,
    private readonly audit: AuditService,
  ) {}

  /** The signed-in user and the organizations they can work in. */
  @Get('me')
  async me(@Ctx() ctx: RequestContext) {
    const memberships = await this.memberships.forUser(ctx.user.id);
    return {
      user: ctx.user,
      memberships: memberships.map((m) => ({
        ...m,
        permissions: ROLE_PERMISSIONS[m.role],
      })),
    };
  }

  /** Self-service sign-up: the first organization, with the caller as administrator. */
  @Post('organizations')
  async createOrganization(
    @Ctx() ctx: RequestContext,
    @Body(new ZodPipe(createOrganizationSchema))
    body: z.infer<typeof createOrganizationSchema>,
  ) {
    const existing = await this.memberships.forUser(ctx.user.id);
    if (existing.length > 0) {
      throw new ConflictException({
        code: 'ALREADY_MEMBER',
        message:
          'Ya perteneces a una organización. Pide una invitación para unirte a otra.',
      });
    }
    const rows = await withScope(this.db, {}, (tx) =>
      tx.execute<{ id: string }>(
        sql`select app_create_organization(${ctx.user.id}, ${body.name}) as id`,
      ),
    );
    const organizationId = rows.rows[0].id;
    this.audit.record(
      {
        ...ctx,
        membership: {
          organizationId,
          organizationName: body.name,
          role: 'admin_org',
          companyIds: null,
        },
      },
      {
        action: 'organization.create',
        entityType: 'organization',
        entityId: organizationId,
        after: body,
      },
    );
    return {
      organizationId,
      organizationName: body.name,
      role: 'admin_org' as const,
      companyIds: null,
    };
  }
}
