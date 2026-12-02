import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Resend de-duplicates retries with the same key for 24 h. */
  idempotencyKey?: string;
  tags?: Record<string, string>;
}

export interface EmailResult {
  sent: boolean;
  id?: string;
  /** Why it was not sent (logged; never shown raw to users). */
  reason?: 'disabled' | 'rejected' | 'unreachable';
}

const RESEND_URL = 'https://api.resend.com/emails';

/**
 * Transactional email through Resend (https://resend.com). Without
 * RESEND_API_KEY it is disabled: calls return `{ sent: false }` and the app
 * falls back to showing links to copy. It never throws, so a mail outage
 * cannot break the action that triggered the email.
 */
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  get enabled(): boolean {
    return Boolean(this.config.RESEND_API_KEY);
  }

  async send(message: EmailMessage): Promise<EmailResult> {
    if (!this.config.RESEND_API_KEY) return { sent: false, reason: 'disabled' };
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.config.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    };
    if (message.idempotencyKey)
      headers['Idempotency-Key'] = message.idempotencyKey;
    try {
      const res = await fetch(RESEND_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          from: this.config.EMAIL_FROM,
          to: [message.to],
          reply_to: this.config.EMAIL_REPLY_TO || undefined,
          subject: message.subject,
          html: message.html,
          text: message.text,
          tags: message.tags
            ? Object.entries(message.tags).map(([name, value]) => ({
                name,
                value,
              }))
            : undefined,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        this.logger.error(
          `Resend rejected email (${res.status}): ${body.slice(0, 300)}`,
        );
        return { sent: false, reason: 'rejected' };
      }
      const data = (await res.json()) as { id?: string };
      return { sent: true, id: data.id };
    } catch (err) {
      this.logger.error('Resend unreachable', err as Error);
      return { sent: false, reason: 'unreachable' };
    }
  }
}
