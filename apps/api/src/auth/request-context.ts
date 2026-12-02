import {
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Permission, Role } from './permissions';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  twoFactorEnabled: boolean;
}

export interface MembershipContext {
  organizationId: string;
  organizationName: string;
  role: Role;
  /** `null` = every company in the organization. */
  companyIds: string[] | null;
}

export interface RequestContext {
  user: AuthUser;
  sessionId: string;
  /** Set on routes that require a tenant. */
  membership?: MembershipContext;
}

export type AuthedRequest = Request & { ctx?: RequestContext };

export const IS_PUBLIC = 'pt:isPublic';
export const REQUIRED_PERMISSION = 'pt:permission';
export const NEEDS_TENANT = 'pt:needsTenant';

/** No session required. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Requires a tenant (X-Organization-Id or the user's only organization) and this permission. */
export const RequirePermission = (permission: Permission) =>
  SetMetadata(REQUIRED_PERMISSION, permission);

export const Ctx = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): RequestContext => {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!req.ctx)
      throw new Error('Request context missing: route is not authenticated');
    return req.ctx;
  },
);

/** Membership of a tenant route (throws if the route has no tenant). */
export function tenantOf(ctx: RequestContext): MembershipContext {
  if (!ctx.membership)
    throw new Error('Route has no tenant: add @RequirePermission');
  return ctx.membership;
}
