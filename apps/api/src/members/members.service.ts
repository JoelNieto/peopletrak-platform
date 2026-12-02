import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  authUser,
  companies,
  type Database,
  invitations,
  memberships,
  type Tx,
  withScope,
  withTenant,
} from '@peopletrak/db';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import type { MembershipContext } from '../auth/request-context';
import { APP_CONFIG, type AppConfig } from '../config';
import { DB } from '../db/db.module';
import { EmailService } from '../email/email.service';
import { invitationEmail } from '../email/templates';
import { isUniqueViolation, pgMessage } from '../common/pg-errors';
import type {
  CreateInvitationInput,
  UpdateMemberInput,
} from './members.schemas';

const INVITATION_DAYS = 7;

export interface Inviter {
  id: string;
  name: string;
}

export interface CreatedInvitation {
  id: string;
  email: string;
  role: 'admin_org' | 'rrhh' | 'consulta';
  companyIds: string[] | null;
  expiresAt: Date;
  status: 'pendiente';
  /** One-time link; shown once to the inviter as a fallback to the email. */
  url: string;
  emailSent: boolean;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}

const invitationStatus = sql<
  'pendiente' | 'aceptada' | 'vencida' | 'revocada'
>`case
  when ${invitations.revokedAt} is not null then 'revocada'
  when ${invitations.acceptedAt} is not null then 'aceptada'
  when ${invitations.expiresAt} <= now() then 'vencida'
  else 'pendiente' end`;

/** Errors raised by the database functions, mapped to user-facing answers. */
const DB_ERRORS: Record<string, () => Error> = {
  INVITATION_NOT_FOUND: () =>
    new NotFoundException({
      code: 'INVITATION_NOT_FOUND',
      message: 'Este enlace de invitación no existe.',
    }),
  INVITATION_REVOKED: () =>
    new ConflictException({
      code: 'INVITATION_REVOKED',
      message: 'Esta invitación fue cancelada. Pide una nueva.',
    }),
  INVITATION_USED: () =>
    new ConflictException({
      code: 'INVITATION_USED',
      message: 'Esta invitación ya se usó. Inicia sesión.',
    }),
  INVITATION_EXPIRED: () =>
    new ConflictException({
      code: 'INVITATION_EXPIRED',
      message: 'Esta invitación venció. Pide una nueva.',
    }),
  INVITATION_EMAIL_MISMATCH: () =>
    new ConflictException({
      code: 'INVITATION_EMAIL_MISMATCH',
      message:
        'Esta invitación es para otro correo. Inicia sesión con el correo invitado.',
    }),
  ALREADY_MEMBER: () =>
    new ConflictException({
      code: 'ALREADY_MEMBER',
      message: 'Ya perteneces a esta organización.',
    }),
  LAST_ADMIN: () =>
    new ConflictException({
      code: 'LAST_ADMIN',
      message:
        'La organización necesita al menos un administrador. Nombra a otro antes de hacer este cambio.',
    }),
};

function mapDbError(err: unknown): unknown {
  const make = DB_ERRORS[pgMessage(err) ?? ''];
  return make ? make() : err;
}

@Injectable()
export class MembersService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly email: EmailService,
  ) {}

  // ── Members ─────────────────────────────────────────────────────────────
  listMembers(m: MembershipContext) {
    return withTenant(this.db, m.organizationId, (tx) =>
      tx
        .select({
          userId: memberships.userId,
          name: authUser.name,
          email: authUser.email,
          role: memberships.role,
          companyIds: memberships.companyIds,
          twoFactorEnabled: sql<boolean>`coalesce(${authUser.twoFactorEnabled}, false)`,
          since: memberships.createdAt,
        })
        .from(memberships)
        .innerJoin(authUser, eq(authUser.id, memberships.userId))
        .orderBy(asc(authUser.name)),
    );
  }

  async updateMember(
    m: MembershipContext,
    userId: string,
    input: UpdateMemberInput,
  ) {
    try {
      return await withTenant(this.db, m.organizationId, async (tx) => {
        await this.assertCompanies(tx, input.companyIds);
        const [before] = await tx
          .select()
          .from(memberships)
          .where(eq(memberships.userId, userId));
        if (!before) throw memberNotFound();
        const companyIds = input.role === 'admin_org' ? null : input.companyIds;
        await tx
          .update(memberships)
          .set({ role: input.role, companyIds })
          .where(eq(memberships.userId, userId));
        return {
          before: { role: before.role, companyIds: before.companyIds },
          after: { role: input.role, companyIds },
        };
      });
    } catch (err) {
      throw mapDbError(err);
    }
  }

  async removeMember(m: MembershipContext, userId: string) {
    try {
      return await withTenant(this.db, m.organizationId, async (tx) => {
        const [row] = await tx
          .delete(memberships)
          .where(eq(memberships.userId, userId))
          .returning();
        if (!row) throw memberNotFound();
        return { role: row.role, companyIds: row.companyIds };
      });
    } catch (err) {
      throw mapDbError(err);
    }
  }

  // ── Invitations ─────────────────────────────────────────────────────────
  listInvitations(m: MembershipContext) {
    return withTenant(this.db, m.organizationId, (tx) =>
      tx
        .select({
          id: invitations.id,
          email: invitations.email,
          role: invitations.role,
          companyIds: invitations.companyIds,
          status: invitationStatus,
          expiresAt: invitations.expiresAt,
          createdAt: invitations.createdAt,
          invitedBy: authUser.name,
        })
        .from(invitations)
        .innerJoin(authUser, eq(authUser.id, invitations.invitedBy))
        .orderBy(desc(invitations.createdAt))
        .limit(50),
    );
  }

  /** Creates an invitation and returns the one-time link (only its hash is stored). */
  async createInvitation(
    m: MembershipContext,
    inviter: Inviter,
    input: CreateInvitationInput,
  ): Promise<CreatedInvitation> {
    const invitedBy = inviter.id;
    const token = randomBytes(32).toString('base64url');
    const companyIds = input.role === 'admin_org' ? null : input.companyIds;
    try {
      const row = await withTenant(this.db, m.organizationId, async (tx) => {
        await this.assertCompanies(tx, companyIds);
        const [member] = await tx
          .select({ id: memberships.id })
          .from(memberships)
          .innerJoin(authUser, eq(authUser.id, memberships.userId))
          .where(sql`lower(${authUser.email}) = ${input.email}`);
        if (member) {
          throw new ConflictException({
            code: 'ALREADY_MEMBER',
            message: 'Esa persona ya pertenece a tu organización.',
            fields: { email: 'Ya es miembro de la organización.' },
          });
        }
        // An expired, still-open invitation must not block a new one.
        await tx
          .update(invitations)
          .set({ revokedAt: sql`now()` })
          .where(
            and(
              eq(invitations.email, input.email),
              isNull(invitations.acceptedAt),
              isNull(invitations.revokedAt),
              sql`${invitations.expiresAt} <= now()`,
            ),
          );
        const [inv] = await tx
          .insert(invitations)
          .values({
            organizationId: m.organizationId,
            email: input.email,
            role: input.role,
            companyIds,
            tokenHash: hashToken(token),
            invitedBy,
            expiresAt: sql`now() + make_interval(days => ${INVITATION_DAYS})`,
          })
          .returning({
            id: invitations.id,
            email: invitations.email,
            role: invitations.role,
            companyIds: invitations.companyIds,
            expiresAt: invitations.expiresAt,
          });
        return inv;
      });
      return await this.deliver(m, inviter, row, token);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({
          code: 'INVITATION_PENDING',
          message:
            'Ya hay una invitación pendiente para ese correo. Cancélala si necesitas un enlace nuevo.',
          fields: { email: 'Ya tiene una invitación pendiente.' },
        });
      }
      throw err;
    }
  }

  /**
   * Sends a pending (or expired, unaccepted) invitation again. Only the token
   * hash is stored, so a new token is issued: the previous link stops working
   * and the 7 days start over.
   */
  async resendInvitation(
    m: MembershipContext,
    inviter: Inviter,
    id: string,
  ): Promise<CreatedInvitation> {
    const token = randomBytes(32).toString('base64url');
    const [row] = await withTenant(this.db, m.organizationId, (tx) =>
      tx
        .update(invitations)
        .set({
          tokenHash: hashToken(token),
          expiresAt: sql`now() + make_interval(days => ${INVITATION_DAYS})`,
        })
        .where(
          and(
            eq(invitations.id, id),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
          ),
        )
        .returning({
          id: invitations.id,
          email: invitations.email,
          role: invitations.role,
          companyIds: invitations.companyIds,
          expiresAt: invitations.expiresAt,
        }),
    );
    if (!row) {
      throw new NotFoundException({
        code: 'INVITATION_NOT_FOUND',
        message: 'No hay una invitación pendiente con ese id.',
      });
    }
    return this.deliver(m, inviter, row, token);
  }

  /** Emails the link (when Resend is configured) and returns it for the copy fallback. */
  private async deliver(
    m: MembershipContext,
    inviter: Inviter,
    row: Omit<CreatedInvitation, 'status' | 'url' | 'emailSent'>,
    token: string,
  ): Promise<CreatedInvitation> {
    const url = this.invitationUrl(token);
    const message = invitationEmail({
      organizationName: m.organizationName,
      inviterName: inviter.name,
      role: row.role,
      url,
      expiresAt: row.expiresAt,
    });
    const result = await this.email.send({
      to: row.email,
      ...message,
      idempotencyKey: `invitation-${row.id}-${hashToken(token).slice(0, 16)}`,
      tags: { type: 'invitation' },
    });
    return { ...row, status: 'pendiente', url, emailSent: result.sent };
  }

  async revokeInvitation(m: MembershipContext, id: string) {
    const rows = await withTenant(this.db, m.organizationId, (tx) =>
      tx
        .update(invitations)
        .set({ revokedAt: sql`now()` })
        .where(
          and(
            eq(invitations.id, id),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
          ),
        )
        .returning({ id: invitations.id, email: invitations.email }),
    );
    if (rows.length === 0) {
      throw new NotFoundException({
        code: 'INVITATION_NOT_FOUND',
        message: 'No hay una invitación pendiente con ese id.',
      });
    }
    return rows[0];
  }

  /** Public: what the invitation page shows before signing in. */
  async previewInvitation(token: string) {
    const result = await withScope(this.db, {}, (tx) =>
      tx.execute<{
        organization_name: string;
        email: string;
        role: string;
        inviter_name: string;
        status: string;
      }>(sql`select * from app_invitation_preview(${hashToken(token)})`),
    );
    const row = result.rows[0];
    if (!row) throw DB_ERRORS['INVITATION_NOT_FOUND']();
    return {
      organizationName: row.organization_name,
      email: row.email,
      role: row.role,
      invitedBy: row.inviter_name,
      status: row.status,
    };
  }

  async acceptInvitation(userId: string, token: string): Promise<string> {
    try {
      const result = await withScope(this.db, {}, (tx) =>
        tx.execute<{ id: string }>(
          sql`select app_accept_invitation(${userId}, ${hashToken(token)}) as id`,
        ),
      );
      return result.rows[0].id;
    } catch (err) {
      throw mapDbError(err);
    }
  }

  private invitationUrl(token: string): string {
    const origin = this.config.WEB_ORIGINS.split(',')[0]
      .trim()
      .replace(/\/$/, '');
    return `${origin}/invitacion/${token}`;
  }

  /** Company scopes must name companies of this organization (RLS hides the rest). */
  private async assertCompanies(tx: Tx, ids: string[] | null) {
    if (!ids) return;
    const found = await tx
      .select({ id: companies.id })
      .from(companies)
      .where(inArray(companies.id, ids));
    if (found.length !== new Set(ids).size) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Revisa los datos marcados.',
        fields: {
          companyIds: 'Alguna de las empresas no existe en tu organización.',
        },
      });
    }
  }
}

function memberNotFound() {
  return new NotFoundException({
    code: 'MEMBER_NOT_FOUND',
    message: 'Esa persona no pertenece a tu organización.',
  });
}
