import type { EmailTemplate, EmailTemplateDataMap, OtpEmailData } from '@repo/backend';
import type { Logger } from 'pino';
import type { Mailer } from '@/mail';
import { redactOutboxPayload, type OutboxMessage } from '../model/emails.model';
import type { EmailsRepository } from '../model/emails.repository';
import {
  EXPIRED_EMAIL_REASON,
  isEmailExpired,
  nextSendLease,
  planFailureOutcome,
  RETRY_BATCH_SIZE,
} from './emails.policy';
import { renderEmailTemplate } from './emails.templates';

export type EmailsRepositoryPort = Pick<
  EmailsRepository,
  'createOrFind' | 'claimDue' | 'markSent' | 'markRetry' | 'markFailed'
>;

export type SendEmailInput<T extends EmailTemplate = EmailTemplate> = {
  template: T;
  to: string;
  data: EmailTemplateDataMap[T];
  idempotencyKey: string;
};

export type SendEmailResult = {
  id: string;
};

export class EmailsService {
  constructor(
    private readonly repository: EmailsRepositoryPort,
    private readonly mailer: Mailer,
    private readonly logger: Logger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async send<T extends EmailTemplate>(input: SendEmailInput<T>): Promise<SendEmailResult> {
    const current = this.now();
    const { message, created } = await this.repository.createOrFind({
      idempotencyKey: input.idempotencyKey,
      type: input.template,
      recipient: input.to,
      payload: { ...input.data },
      availableAt: nextSendLease(current),
      createdAt: current,
    });

    if (!created) {
      return { id: message.id };
    }

    await this.deliver(message);
    return { id: message.id };
  }

  async retryDue(limit = RETRY_BATCH_SIZE): Promise<number> {
    const current = this.now();
    const due = await this.repository.claimDue(limit, current, nextSendLease(current));

    for (const message of due) {
      await this.deliver(message);
    }

    return due.length;
  }

  private async deliver(message: OutboxMessage): Promise<void> {
    let data: OtpEmailData;
    try {
      data = parseOtpPayload(message.payload);
    } catch (err) {
      await this.recordDeliveryFailure(message, err);
      return;
    }

    const current = this.now();
    if (isEmailExpired(message.createdAt, data.expiresInMinutes, current)) {
      this.logger.warn(
        { messageId: message.id, template: message.type, attempts: message.attempts },
        'email code expired before delivery; marking failed',
      );
      await this.repository.markFailed({
        id: message.id,
        type: message.type,
        recipient: message.recipient,
        attempts: message.attempts,
        lastError: EXPIRED_EMAIL_REASON,
        redactedPayload: redactOutboxPayload(message.payload),
        failedAt: current,
      });
      return;
    }

    try {
      const rendered = renderEmailTemplate(message.type, data, message.recipient);
      const { messageId } = await this.mailer.send({
        to: message.recipient,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
      });

      await this.repository.markSent({
        id: message.id,
        type: message.type,
        recipient: message.recipient,
        redactedPayload: redactOutboxPayload(message.payload),
        providerMessageId: messageId || null,
        sentAt: this.now(),
      });
    } catch (err) {
      await this.recordDeliveryFailure(message, err);
    }
  }

  private async recordDeliveryFailure(message: OutboxMessage, err: unknown): Promise<void> {
    const failedAt = this.now();
    const errorMessage = err instanceof Error ? err.message : String(err);
    const outcome = planFailureOutcome(message.attempts, failedAt);

    if (outcome.status === 'failed') {
      this.logger.error(
        { err, messageId: message.id, template: message.type, attempts: outcome.attempts },
        'email delivery permanently failed',
      );
      await this.repository.markFailed({
        id: message.id,
        type: message.type,
        recipient: message.recipient,
        attempts: outcome.attempts,
        lastError: errorMessage,
        redactedPayload: redactOutboxPayload(message.payload),
        failedAt,
      });
      return;
    }

    this.logger.warn(
      {
        err,
        messageId: message.id,
        template: message.type,
        attempts: outcome.attempts,
        nextAttemptAt: outcome.availableAt,
      },
      'email delivery failed; scheduled retry',
    );
    await this.repository.markRetry({
      id: message.id,
      attempts: outcome.attempts,
      lastError: errorMessage,
      availableAt: outcome.availableAt,
      updatedAt: failedAt,
    });
  }
}

function parseOtpPayload(payload: Record<string, unknown>): OtpEmailData {
  const { fullName, code, expiresInMinutes } = payload;
  if (
    typeof fullName !== 'string' ||
    typeof code !== 'string' ||
    typeof expiresInMinutes !== 'number'
  ) {
    throw new Error('Invalid stored email template payload');
  }

  return { fullName, code, expiresInMinutes };
}
