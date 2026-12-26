import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type {
  OrderTicketDelivery,
  TicketEmailRequest,
  TicketEmailRequestKind,
} from '@/modules/orders';
import {
  REFUND_MAIL_KINDS,
  type RefundMail,
  type RefundMailData,
  type RefundMailKind,
  type RefundMailQueue,
} from '@/modules/refunds';

type BaseClaim = { id: string; orderId: string; key: string; attempts: number };
export type TicketEmailClaim = BaseClaim & {
  kind: TicketEmailRequestKind;
  refundId: null;
  data: null;
};
export type RefundEmailClaim = BaseClaim & {
  kind: RefundMailKind;
  refundId: string;
  data: RefundMailData;
};
export type EmailClaim = TicketEmailClaim | RefundEmailClaim;

const DELIVERABLE_KINDS: readonly (TicketEmailRequestKind | RefundMailKind)[] = [
  'initial',
  'resend',
  ...REFUND_MAIL_KINDS,
];

/** Ticket and refund emails, sent by one worker with the key and snapshot saved here. */
export class TicketEmailRepository implements OrderTicketDelivery, RefundMailQueue {
  constructor(private readonly db: Db) {}
  async enqueueInitial(trx: Knex.Transaction, orderId: string) {
    await trx('ticket_email_requests')
      .insert({ order_id: orderId, kind: 'initial', idempotency_key: trx.raw('gen_random_uuid()') })
      .onConflict(trx.raw("(order_id) WHERE kind='initial'"))
      .ignore();
  }

  async enqueueRefund(trx: Knex.Transaction, { orderId, refundId, kind, data }: RefundMail) {
    await trx('ticket_email_requests').insert({
      order_id: orderId,
      refund_id: refundId,
      kind,
      data,
      idempotency_key: trx.raw('gen_random_uuid()'),
    });
  }

  findRequest(trx: Knex.Transaction, key: string) {
    return trx('ticket_email_requests')
      .where({ idempotency_key: key })
      .first<TicketEmailRequest | undefined>('id', 'order_id as orderId', 'kind');
  }

  async recentResends(trx: Knex.Transaction, orderId: string, windowSeconds: number) {
    const row = await trx('ticket_email_requests')
      .where({ order_id: orderId, kind: 'resend' })
      .whereRaw('created_at > now() - make_interval(secs => ?)', [windowSeconds])
      .first<{ count: string; oldestAt: Date | null }>(
        trx.raw('count(*) AS count'),
        trx.raw('min(created_at) AS "oldestAt"'),
      );
    return { count: Number(row?.count ?? 0), oldestAt: row?.oldestAt ?? null };
  }

  async enqueueResend(trx: Knex.Transaction, orderId: string, key: string) {
    const [row] = await trx('ticket_email_requests')
      .insert({ order_id: orderId, kind: 'resend', idempotency_key: key })
      .onConflict('idempotency_key')
      .ignore()
      .returning<{ id: string }[]>('id');
    return row?.id;
  }

  claim() {
    return this.db.transaction(async (trx) => {
      const due = await trx('ticket_email_requests')
        .where({ status: 'pending' })
        .whereIn('kind', DELIVERABLE_KINDS)
        .whereRaw('next_attempt_at <= now() AND (lease_until IS NULL OR lease_until <= now())')
        .orderBy('next_attempt_at')
        .forUpdate()
        .skipLocked()
        .first<{ id: string }>('id');
      if (!due) return;
      const [row] = await trx('ticket_email_requests')
        .where({ id: due.id })
        .update({
          attempts: trx.raw('attempts+1'),
          lease_until: trx.raw("now()+interval '60 seconds'"),
        })
        .returning<EmailClaim[]>([
          'id',
          'order_id as orderId',
          'kind',
          'refund_id as refundId',
          'data',
          'idempotency_key as key',
          'attempts',
        ]);
      return row;
    });
  }

  async finish(
    claim: EmailClaim,
    messageId: string | undefined,
    delay: number | undefined,
    error = 'delivery_unconfirmed',
  ) {
    await this.db('ticket_email_requests')
      .where({ id: claim.id, attempts: claim.attempts, status: 'pending' })
      .update({
        lease_until: null,
        ...(messageId
          ? {
              status: 'accepted',
              accepted_at: this.db.fn.now(),
              notification_message_id: messageId,
              last_error: null,
            }
          : {
              status: delay ? 'pending' : 'failed',
              last_error: error,
              next_attempt_at: this.db.raw('now()+make_interval(secs => ?)', [delay ?? 0]),
            }),
      });
  }
}
