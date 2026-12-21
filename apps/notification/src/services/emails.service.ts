import type { SendEmailBody, SendEmailDto } from '@repo/backend';
import type { Logger } from 'pino';
import type { Mailer } from '@/mail';
import { redactOutboxPayload, type OutboxMessage } from '../model/emails.model';
import type { EmailsRepository } from '../model/emails.repository';
import {
  EXPIRED_EMAIL_REASON,
  prepareDelivery,
  nextSendLease,
  planFailureOutcome,
  RETRY_BATCH_SIZE,
} from './emails.policy';
import { renderEmailTemplate } from './emails.templates';

export type SendEmailResult = SendEmailDto;
type FailureStage = 'invalid_payload' | 'render' | 'smtp' | 'mark_sent';

export class EmailsService {
  constructor(
    private readonly repository: EmailsRepository,
    private readonly mailer: Mailer,
    private readonly logger: Logger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async send(input: SendEmailBody): Promise<SendEmailResult> {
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
    const current = this.now();
    const prepared = prepareDelivery(message, current);
    if (prepared.kind === 'invalid') return this.recordDeliveryFailure(message, 'invalid_payload');
    if (prepared.kind === 'expired') {
      this.logger.warn(
        { messageId: message.id, template: message.type, attempts: message.attempts },
        'Email code expired before delivery',
      );
      return this.repository.markFailed({
        ...terminalFields(message),
        attempts: message.attempts,
        lastError: EXPIRED_EMAIL_REASON,
        failedAt: current,
      });
    }
    let stage: FailureStage = 'render';
    try {
      const rendered =
        prepared.template === 'booking-ticket'
          ? renderEmailTemplate(prepared.template, prepared.data, message.recipient)
          : renderEmailTemplate(prepared.template, prepared.data, message.recipient);
      stage = 'smtp';
      const { messageId } = await this.mailer.send({ to: message.recipient, ...rendered });
      stage = 'mark_sent';
      await this.repository.markSent({
        ...terminalFields(message),
        providerMessageId: messageId || null,
        sentAt: this.now(),
      });
    } catch {
      // Preserve the retry policy even when SMTP accepted the email but recording it failed.
      await this.recordDeliveryFailure(message, stage);
    }
  }

  private async recordDeliveryFailure(message: OutboxMessage, stage: FailureStage) {
    const failedAt = this.now();
    const outcome = planFailureOutcome(message.attempts, failedAt);
    // Transport exceptions may contain credentials, message bodies or SMTP responses.
    const fields = {
      messageId: message.id,
      template: message.type,
      attempts: outcome.attempts,
      stage,
    };
    if (outcome.status === 'failed') {
      this.logger.error(fields, 'Email delivery permanently failed');
      return this.repository.markFailed({
        ...terminalFields(message),
        attempts: outcome.attempts,
        lastError: stage,
        failedAt,
      });
    }
    this.logger.warn(
      { ...fields, nextAttemptAt: outcome.availableAt },
      'Email delivery failed; scheduled retry',
    );
    await this.repository.markRetry({
      id: message.id,
      attempts: outcome.attempts,
      lastError: stage,
      availableAt: outcome.availableAt,
      updatedAt: failedAt,
    });
  }
}

function terminalFields(message: OutboxMessage) {
  return {
    id: message.id,
    type: message.type,
    recipient: message.recipient,
    redactedPayload: redactOutboxPayload(message.payload),
  };
}
