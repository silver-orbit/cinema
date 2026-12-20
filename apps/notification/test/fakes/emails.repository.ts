import { randomUUID } from 'node:crypto';
import type { EmailsRepository } from '@/model/emails.repository';
import type { EmailLog, OutboxMessage } from '@/model/emails.model';

export type FakeEmailsRepository = EmailsRepository & {
  readonly messages: OutboxMessage[];
  readonly logs: EmailLog[];
};

export function createFakeEmailsRepository(
  initialMessages: readonly OutboxMessage[] = [],
): FakeEmailsRepository {
  const messages: OutboxMessage[] = initialMessages.map((msg) => ({
    ...msg,
    payload: { ...msg.payload },
  }));
  const logs: EmailLog[] = [];

  const fake = {
    messages,
    logs,

    async createOrFind(input) {
      const existing = messages.find((item) => item.idempotencyKey === input.idempotencyKey);
      if (existing) {
        return { message: cloneMessage(existing), created: false };
      }

      const created: OutboxMessage = {
        id: randomUUID(),
        idempotencyKey: input.idempotencyKey,
        type: input.type,
        recipient: input.recipient,
        payload: { ...input.payload },
        status: 'pending',
        attempts: 0,
        lastError: null,
        availableAt: input.availableAt,
        sentAt: null,
        createdAt: input.createdAt,
        updatedAt: input.createdAt,
      };
      messages.push(created);
      return { message: cloneMessage(created), created: true };
    },

    async claimDue(limit, now, leaseUntil) {
      if (limit <= 0) return [];

      const due = messages
        .filter((item) => item.status === 'pending' && item.availableAt <= now)
        .sort(
          (a, b) => a.availableAt.getTime() - b.availableAt.getTime() || a.id.localeCompare(b.id),
        )
        .slice(0, limit);

      for (const item of due) {
        item.availableAt = leaseUntil;
        item.updatedAt = now;
      }

      return due.map(cloneMessage);
    },

    async markSent(params) {
      const target = messages.find((item) => item.id === params.id && item.status === 'pending');
      if (!target) return;

      target.status = 'sent';
      target.payload = { ...params.redactedPayload };
      target.lastError = null;
      target.sentAt = params.sentAt;
      target.updatedAt = params.sentAt;

      if (!logs.some((log) => log.messageId === params.id)) {
        logs.push({
          id: randomUUID(),
          messageId: params.id,
          template: params.type,
          toEmail: params.recipient,
          status: 'sent',
          providerMessageId: params.providerMessageId,
          error: null,
          createdAt: params.sentAt,
        });
      }
    },

    async markRetry(params) {
      const target = messages.find((item) => item.id === params.id && item.status === 'pending');
      if (!target) return;

      target.attempts = params.attempts;
      target.lastError = params.lastError;
      target.availableAt = params.availableAt;
      target.updatedAt = params.updatedAt;
    },

    async markFailed(params) {
      const target = messages.find((item) => item.id === params.id && item.status === 'pending');
      if (!target) return;

      target.status = 'failed';
      target.attempts = params.attempts;
      target.lastError = params.lastError;
      target.payload = { ...params.redactedPayload };
      target.updatedAt = params.failedAt;

      if (!logs.some((log) => log.messageId === params.id)) {
        logs.push({
          id: randomUUID(),
          messageId: params.id,
          template: params.type,
          toEmail: params.recipient,
          status: 'failed',
          providerMessageId: null,
          error: params.lastError,
          createdAt: params.failedAt,
        });
      }
    },
  } satisfies Pick<FakeEmailsRepository, keyof FakeEmailsRepository>;
  return fake as FakeEmailsRepository;
}

function cloneMessage(message: OutboxMessage): OutboxMessage {
  return { ...message, payload: { ...message.payload } };
}
