import {
  BadRequestException,
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { isUuid } from '@peopletrak/db';
import { fromNodeHeaders } from 'better-auth/node';
import { AUTH, type Auth } from './auth';
import { MembershipsService } from './memberships.service';
import { can, MFA_REQUIRED_ROLES, type Permission } from './permissions';
import {
  type AuthedRequest,
  IS_PUBLIC,
  REQUIRED_PERMISSION,
} from './request-context';

/**
 * Global guard. Every route needs a valid session unless marked @Public();
 * routes with @RequirePermission() also resolve the tenant, enforce MFA for
 * roles that require it, and check the permission. Verified on every request.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(AUTH) private readonly auth: Auth,
    private readonly memberships: MembershipsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets))
      return true;

    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const session = await this.auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });
    if (!session) {
      throw new UnauthorizedException({
        code: 'UNAUTHENTICATED',
        message: 'Inicia sesión para continuar.',
      });
    }
    const user = session.user as typeof session.user & {
      twoFactorEnabled?: boolean | null;
    };
    req.ctx = {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        twoFactorEnabled: Boolean(user.twoFactorEnabled),
      },
      sessionId: session.session.id,
    };

    const permission = this.reflector.getAllAndOverride<Permission | undefined>(
      REQUIRED_PERMISSION,
      targets,
    );
    if (!permission) return true;

    const all = await this.memberships.forUser(user.id);
    const header = req.headers['x-organization-id'];
    const requested = Array.isArray(header) ? header[0] : header;
    let membership;
    if (requested) {
      if (!isUuid(requested)) {
        throw new BadRequestException({
          code: 'INVALID_ORGANIZATION',
          message: 'Organización no válida.',
        });
      }
      membership = all.find((m) => m.organizationId === requested);
    } else if (all.length === 1) {
      membership = all[0];
    } else if (all.length > 1) {
      throw new BadRequestException({
        code: 'ORGANIZATION_REQUIRED',
        message: 'Elige una organización (cabecera X-Organization-Id).',
      });
    }
    if (!membership) {
      throw new ForbiddenException({
        code: 'NOT_A_MEMBER',
        message: 'No tienes acceso a esta organización.',
      });
    }
    if (
      MFA_REQUIRED_ROLES.includes(membership.role) &&
      !req.ctx.user.twoFactorEnabled
    ) {
      throw new ForbiddenException({
        code: 'MFA_REQUIRED',
        message: 'Activa la verificación en dos pasos para continuar.',
      });
    }
    if (!can(membership.role, permission)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Tu rol no permite esta acción.',
      });
    }
    req.ctx.membership = membership;
    return true;
  }
}
