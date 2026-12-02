import { Inject, Injectable, Logger } from '@nestjs/common';
import { auditLog, withScope, type Database } from '@peopletrak/db';
import { DB } from '../db/db.module';
import type { RequestContext } from '../auth/request-context';

export interface AuditEvent {
  action: string;
  entityType: string;
  entityId?: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
}

/**
 * Non-blocking audit trail (PRD: "Servicio no bloqueante"): events are written
 * after the business transaction commits; a failure is logged, never thrown
 * back to the user.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(@Inject(DB) private readonly db: Database) {}

  record(ctx: RequestContext, event: AuditEvent): void {
    const organizationId = ctx.membership?.organizationId;
    void withScope(this.db, { organizationId }, (tx) =>
      tx.insert(auditLog).values({
        organizationId: organizationId ?? null,
        actorUserId: ctx.user.id,
        actorRole: ctx.membership?.role ?? 'usuario',
        action: event.action,
        entityType: event.entityType,
        entityId: event.entityId,
        before: event.before ?? null,
        after: event.after ?? null,
        reason: event.reason,
      }),
    ).catch((err: unknown) =>
      this.logger.error(`audit write failed: ${event.action}`, err as Error),
    );
  }
}
