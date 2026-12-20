import type { EmailTemplate } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type {
  CreateOrFindOutboxResult,
  EmailLogStatus,
  MarkOutboxFailedParams,
  MarkOutboxRetryParams,
  MarkOutboxSentParams,
  NewOutboxMessage,
  OutboxMessage,
  OutboxStatus,
} from './emails.model';

type OutboxRow = {
  id: string;
  idempotency_key: string;
  type: EmailTemplate;
  recipient: string;
  payload: Record<string, unknown>;
  status: OutboxStatus;
  attempts: number;
  last_error: string | null;
  available_at: Date;
  sent_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

type EmailLogRow = {
  id: string;
  message_id: string;
  template: EmailTemplate;
  to_email: string;
  status: EmailLogStatus;
  provider_message_id: string | null;
  error: string | null;
  created_at: Date;
};

const OUTBOX_COLUMNS: (keyof OutboxRow)[] = [
  'id',
  'idempotency_key',
  'type',
  'recipient',
  'payload',
  'status',
  'attempts',
  'last_error',
  'available_at',
  'sent_at',
  'created_at',
  'updated_at',
];

export class EmailsRepository {
  constructor(private readonly db: Db) {}

  private outbox(db: Db = this.db) {
    return db<OutboxRow>('outbox_messages');
  }

  private emailLogs(db: Knex.Transaction) {
    return db<EmailLogRow>('email_logs');
  }

  /**
   * Inserts once per idempotency key. A concurrent insert with the same key waits on the unique
   * index until the first commits, then hits the conflict and reads the existing row, so every
   * caller gets the same id and only the creator delivers.
   */
  async createOrFind(message: NewOutboxMessage): Promise<CreateOrFindOutboxResult> {
    const [inserted] = await this.outbox()
      .insert({
        idempotency_key: message.idempotencyKey,
        type: message.type,
        recipient: message.recipient,
        payload: message.payload,
        status: 'pending',
        attempts: 0,
        available_at: message.availableAt,
        created_at: message.createdAt,
        updated_at: message.createdAt,
      })
      .onConflict('idempotency_key')
      .ignore()
      .returning<OutboxRow[]>(OUTBOX_COLUMNS);

    if (inserted) {
      return { message: toOutboxMessage(inserted), created: true };
    }

    const existing = await this.outbox()
      .where({ idempotency_key: message.idempotencyKey })
      .first<OutboxRow>(OUTBOX_COLUMNS);
    if (!existing) {
      throw new Error('Outbox message missing after conflict');
    }

    return { message: toOutboxMessage(existing), created: false };
  }

  /**
   * Claims due pending messages under `FOR UPDATE SKIP LOCKED` and pushes `available_at` forward
   * so concurrent workers do not pick the same rows while SMTP delivery is in flight.
   */
  async claimDue(limit: number, now: Date, leaseUntil: Date): Promise<OutboxMessage[]> {
    if (limit <= 0) return [];

    return this.db.transaction(async (trx) => {
      const rows = await this.outbox(trx)
        .where({ status: 'pending' })
        .andWhere('available_at', '<=', now)
        .orderBy([
          { column: 'available_at', order: 'asc' },
          { column: 'id', order: 'asc' },
        ])
        .limit(limit)
        .forUpdate()
        .skipLocked()
        .select<OutboxRow[]>(OUTBOX_COLUMNS);

      if (rows.length === 0) return [];

      const ids = rows.map((row) => row.id);
      await this.outbox(trx)
        .whereIn('id', ids)
        .update({ available_at: leaseUntil, updated_at: now });

      return rows.map((row) =>
        toOutboxMessage({ ...row, available_at: leaseUntil, updated_at: now }),
      );
    });
  }

  async markRetry(params: MarkOutboxRetryParams): Promise<void> {
    await this.outbox().where({ id: params.id, status: 'pending' }).update({
      attempts: params.attempts,
      last_error: params.lastError,
      available_at: params.availableAt,
      updated_at: params.updatedAt,
    });
  }

  markSent(params: MarkOutboxSentParams) {
    return this.finish({ ...params, status: 'sent' });
  }

  markFailed(params: MarkOutboxFailedParams) {
    return this.finish({ ...params, status: 'failed' });
  }

  private async finish(
    result:
      (MarkOutboxSentParams & { status: 'sent' }) | (MarkOutboxFailedParams & { status: 'failed' }),
  ) {
    const at = result.status === 'sent' ? result.sentAt : result.failedAt;
    const error = result.status === 'failed' ? result.lastError : null;
    await this.db.transaction(async (trx) => {
      const changed = await this.outbox(trx)
        .where({ id: result.id, status: 'pending' })
        .update({
          status: result.status,
          payload: result.redactedPayload,
          last_error: error,
          updated_at: at,
          ...(result.status === 'sent' ? { sent_at: at } : { attempts: result.attempts }),
        });
      if (!changed) return;
      await this.emailLogs(trx)
        .insert({
          message_id: result.id,
          template: result.type,
          to_email: result.recipient,
          status: result.status,
          provider_message_id: result.status === 'sent' ? result.providerMessageId : null,
          error,
          created_at: at,
        })
        .onConflict('message_id')
        .ignore();
    });
  }
}

function toOutboxMessage(row: OutboxRow): OutboxMessage {
  return {
    id: row.id,
    idempotencyKey: row.idempotency_key,
    type: row.type,
    recipient: row.recipient,
    payload: row.payload,
    status: row.status,
    attempts: row.attempts,
    lastError: row.last_error,
    availableAt: row.available_at,
    sentAt: row.sent_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
