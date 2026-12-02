import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { MembershipsService } from '../auth/memberships.service';
import {
  Ctx,
  Public,
  RequirePermission,
  type RequestContext,
  tenantOf,
} from '../auth/request-context';
import { AuditService } from '../common/audit.service';
import { ZodPipe } from '../common/zod.pipe';
import {
  acceptInvitationSchema,
  type CreateInvitationInput,
  createInvitationSchema,
  type UpdateMemberInput,
  updateMemberSchema,
} from './members.schemas';
import { MembersService } from './members.service';

@Controller('members')
export class MembersController {
  constructor(
    private readonly members: MembersService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission('usuarios.gestionar')
  list(@Ctx() ctx: RequestContext) {
    return this.members.listMembers(tenantOf(ctx));
  }

  @Patch(':userId')
  @RequirePermission('usuarios.gestionar')
  async update(
    @Ctx() ctx: RequestContext,
    @Param('userId') userId: string,
    @Body(new ZodPipe(updateMemberSchema)) body: UpdateMemberInput,
  ) {
    const change = await this.members.updateMember(tenantOf(ctx), userId, body);
    this.audit.record(ctx, {
      action: 'member.update',
      entityType: 'membership',
      entityId: userId,
      ...change,
    });
    return change.after;
  }

  @Delete(':userId')
  @HttpCode(204)
  @RequirePermission('usuarios.gestionar')
  async remove(@Ctx() ctx: RequestContext, @Param('userId') userId: string) {
    const before = await this.members.removeMember(tenantOf(ctx), userId);
    this.audit.record(ctx, {
      action: 'member.remove',
      entityType: 'membership',
      entityId: userId,
      before,
    });
  }
}

@Controller('invitations')
export class InvitationsController {
  constructor(
    private readonly members: MembersService,
    private readonly memberships: MembershipsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission('usuarios.gestionar')
  list(@Ctx() ctx: RequestContext) {
    return this.members.listInvitations(tenantOf(ctx));
  }

  @Post()
  @RequirePermission('usuarios.gestionar')
  async create(
    @Ctx() ctx: RequestContext,
    @Body(new ZodPipe(createInvitationSchema)) body: CreateInvitationInput,
  ) {
    const invitation = await this.members.createInvitation(
      tenantOf(ctx),
      ctx.user,
      body,
    );
    // The link is a secret: it never goes to the audit log.
    const logged = { ...invitation, url: undefined };
    this.audit.record(ctx, {
      action: 'invitation.create',
      entityType: 'invitation',
      entityId: invitation.id,
      after: logged,
    });
    return invitation;
  }

  /** New link, new 7 days; the previous link stops working. */
  @Post(':id/resend')
  @RequirePermission('usuarios.gestionar')
  async resend(
    @Ctx() ctx: RequestContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const invitation = await this.members.resendInvitation(
      tenantOf(ctx),
      ctx.user,
      id,
    );
    this.audit.record(ctx, {
      action: 'invitation.resend',
      entityType: 'invitation',
      entityId: id,
      after: { email: invitation.email, emailSent: invitation.emailSent },
    });
    return invitation;
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('usuarios.gestionar')
  async revoke(
    @Ctx() ctx: RequestContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const revoked = await this.members.revokeInvitation(tenantOf(ctx), id);
    this.audit.record(ctx, {
      action: 'invitation.revoke',
      entityType: 'invitation',
      entityId: id,
      before: revoked,
    });
  }

  /** Public: shown on the invitation page before signing in. */
  @Public()
  @Get('preview/:token')
  preview(@Param('token') token: string) {
    return this.members.previewInvitation(token);
  }

  /** Signed in, not yet a member: joins the organization. */
  @Post('accept')
  async accept(
    @Ctx() ctx: RequestContext,
    @Body(new ZodPipe(acceptInvitationSchema)) body: { token: string },
  ) {
    const organizationId = await this.members.acceptInvitation(
      ctx.user.id,
      body.token,
    );
    const membership = (await this.memberships.forUser(ctx.user.id)).find(
      (m) => m.organizationId === organizationId,
    );
    this.audit.record(
      { ...ctx, membership },
      {
        action: 'invitation.accept',
        entityType: 'membership',
        entityId: ctx.user.id,
        after: membership,
      },
    );
    return { organizationId };
  }
}
