import type { Db } from '@repo/backend/database';
import {
  paymentAttemptSchema,
  paymentEventHistorySchema,
  type PaymentAttempt,
  type PaymentAttemptsQuery,
  type PaymentEventHistory,
  type PaymentEventsQuery,
} from '@repo/backend';
import type { PaginatedHistory, PaymentHistoryReader } from './history.model';

type AttemptProjectionRow = {
  paymentId: string;
  orderId: string;
  amount: number;
  status: string;
  provider: string;
  providerRefSuffix: string | null;
  createdAt: Date;
  expiresAt: Date;
};

type EventProjectionRow = {
  eventId: string;
  paymentId: string | null;
  orderId: string | null;
  amount: number | null;
  currency: string | null;
  occurredAt: Date | null;
  receivedAt: Date;
  reconciliationStatus: string;
  reconciliationReason: string | null;
  relayStatus: string;
  relayOutcome: string | null;
};

export class HistoryRepository implements PaymentHistoryReader {
  constructor(private readonly db: Db) {}

  async attempts({
    orderId,
    page,
    limit,
  }: PaymentAttemptsQuery): Promise<PaginatedHistory<PaymentAttempt>> {
    const baseQuery = this.db('payments').where({ order_id: orderId });
    const [count, rows] = await Promise.all([
      baseQuery.clone().count<{ total: string | number }>('* as total').first(),
      baseQuery
        .clone()
        .orderBy([
          { column: 'created_at', order: 'desc' },
          { column: 'id', order: 'desc' },
        ])
        .limit(limit)
        .offset((page - 1) * limit)
        .select<AttemptProjectionRow[]>(
          'id as paymentId',
          'order_id as orderId',
          'amount',
          'status',
          'provider',
          this.db.raw(`right(nullif(btrim(provider_ref), ''), 6) as "providerRefSuffix"`),
          'created_at as createdAt',
          'expires_at as expiresAt',
        ),
    ]);

    const items = rows.map((row) =>
      paymentAttemptSchema.parse({
        paymentId: row.paymentId,
        orderId: row.orderId,
        amount: row.amount,
        status: row.status,
        provider: row.provider,
        providerRefSuffix: row.providerRefSuffix,
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
      }),
    );

    return {
      items,
      page,
      limit,
      total: Number(count?.total ?? 0),
    };
  }

  async events({
    page,
    limit,
    eventId,
    paymentId,
    reconciliationStatus,
    relayStatus,
  }: PaymentEventsQuery): Promise<PaginatedHistory<PaymentEventHistory>> {
    const baseQuery = this.db('provider_events');
    if (eventId !== undefined) baseQuery.where({ id: eventId });
    if (paymentId !== undefined) baseQuery.where({ payment_id: paymentId });
    if (reconciliationStatus !== undefined) {
      baseQuery.where({ reconciliation_status: reconciliationStatus });
    }
    if (relayStatus !== undefined) baseQuery.where({ relay_status: relayStatus });

    const [count, rows] = await Promise.all([
      baseQuery.clone().count<{ total: string | number }>('* as total').first(),
      baseQuery
        .clone()
        .orderBy([
          { column: 'received_at', order: 'desc' },
          { column: 'id', order: 'desc' },
        ])
        .limit(limit)
        .offset((page - 1) * limit)
        .select<EventProjectionRow[]>(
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
        ),
    ]);

    const items = rows.map((row) =>
      paymentEventHistorySchema.parse({
        eventId: paymentEventHistorySchema.shape.eventId.safeParse(row.eventId).data ?? null,
        paymentId: row.paymentId,
        orderId: row.orderId,
        amount: row.amount,
        currency: row.currency,
        occurredAt: row.occurredAt ? row.occurredAt.toISOString() : null,
        receivedAt: row.receivedAt.toISOString(),
        reconciliationStatus: row.reconciliationStatus,
        reconciliationReason: row.reconciliationReason,
        relayStatus: row.relayStatus,
        relayOutcome: row.relayOutcome,
      }),
    );

    return {
      items,
      page,
      limit,
      total: Number(count?.total ?? 0),
    };
  }
}
