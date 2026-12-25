import type { Db } from '@repo/backend/database';
import { transferNoteOf } from '@/providers/transfer-note';
import type { PaymentProvider } from './payments.model';
import {
  paymentAttemptSchema,
  paymentEventHistorySchema,
  type PaymentAttempt,
  type PaymentAttemptsQuery,
  type PaymentEventsQuery,
} from '@repo/backend';

type AttemptRow = Omit<PaymentAttempt, 'transferNote' | 'createdAt' | 'expiresAt'> & {
  provider: PaymentProvider;
  paymentCode: string | null;
  createdAt: Date;
  expiresAt: Date;
};

export class HistoryRepository {
  constructor(private readonly db: Db) {}
  async attempts({ orderId, page, limit }: PaymentAttemptsQuery) {
    const query = this.db('payments').where({ order_id: orderId });
    const count = await query.clone().count('* as total').first();
    const rows = await query
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(limit)
      .offset((page - 1) * limit)
      .select<AttemptRow[]>(
        'id as paymentId',
        'order_id as orderId',
        'amount',
        'status',
        'provider',
        'provider_order_code as paymentCode',
        this.db.raw(`right(nullif(btrim(provider_ref), ''), 6) as "providerRefSuffix"`),
        'created_at as createdAt',
        'expires_at as expiresAt',
      );
    const items = rows.map(({ paymentCode, ...row }) =>
      paymentAttemptSchema.parse({
        ...row,
        transferNote: transferNoteOf(row.provider, paymentCode),
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
      }),
    );
    return { items, page, limit, total: Number(count?.total ?? 0) };
  }

  async events({
    page,
    limit,
    eventId,
    paymentId,
    reconciliationStatus,
    relayStatus,
  }: PaymentEventsQuery) {
    const query = this.db('provider_events');
    if (eventId) query.where({ id: eventId });
    if (paymentId) query.where({ payment_id: paymentId });
    if (reconciliationStatus) query.where({ reconciliation_status: reconciliationStatus });
    if (relayStatus) query.where({ relay_status: relayStatus });
    const count = await query.clone().count('* as total').first();
    const rows = await query
      .orderBy('received_at', 'desc')
      .orderBy('id', 'desc')
      .limit(limit)
      .offset((page - 1) * limit)
      .select<Record<string, unknown>[]>(
        'id as eventId',
        'payment_id as paymentId',
        'order_id as orderId',
        'amount',
        'currency',
        'occurred_at as occurredAt',
        'received_at as receivedAt',
        'reconciliation_status as reconciliationStatus',
        'reconciliation_reason as reconciliationReason',
        'relay_status as relayStatus',
        'relay_outcome as relayOutcome',
      );
    const items = rows.map((row) =>
      paymentEventHistorySchema.parse({
        ...row,
        eventId: paymentEventHistorySchema.shape.eventId.safeParse(row.eventId).data ?? null,
        occurredAt: (row.occurredAt as Date | null)?.toISOString() ?? null,
        receivedAt: (row.receivedAt as Date).toISOString(),
      }),
    );
    return { items, page, limit, total: Number(count?.total ?? 0) };
  }
}
