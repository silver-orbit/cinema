import { randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import type { PaymentStatus } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { GatewayState } from '@/services/payments.ports';
import type { PaymentProvider } from './payments.model';
import type { PaymentsRepository } from './payments.repository';
import { openReconciliation } from './reconciliations.repository';
import type {
  NewProviderEventRecord,
  ProviderEventRecord,
  ReconciliationReason,
  ReconciliationStatus,
  RecordProviderEventConflictParams,
  RelayOutcome,
  RelayStatus,
  UpdateProviderEventReconciliationParams,
} from './provider-events.model';

type ProviderEventRow = {
  id: string;
  provider: PaymentProvider;
  provider_event_id: string;
  fingerprint: string | null;
  event_state: GatewayState;
  provider_order_code: string | null;
  provider_ref: string | null;
  transaction_ref: string | null;
  amount: number | null;
  currency: string | null;
  occurred_at: Date | null;
  received_at: Date;
  payment_id: string | null;
  order_id: string | null;
  reconciliation_status: ReconciliationStatus;
  reconciliation_reason: ReconciliationReason | null;
  next_payment_status: PaymentStatus | null;
  relay_status: RelayStatus;
  lease_until?: Date | null;
  relayed_at: Date | null;
  relay_outcome: RelayOutcome | null;
  conflict_count: number;
  last_conflict_at: Date | null;
  last_conflict_fingerprint: string | null;
  last_conflict_payload: Record<string, unknown> | null;
  payload: Record<string, unknown>;
  updated_at: Date;
};

const PROVIDER_EVENT_COLUMNS: (keyof ProviderEventRow)[] = [
  'id',
  'provider',
  'provider_event_id',
  'fingerprint',
  'event_state',
  'provider_order_code',
  'provider_ref',
  'transaction_ref',
  'amount',
  'currency',
  'occurred_at',
  'received_at',
  'payment_id',
  'order_id',
  'reconciliation_status',
  'reconciliation_reason',
  'next_payment_status',
  'relay_status',
  'relayed_at',
  'relay_outcome',
  'conflict_count',
  'last_conflict_at',
  'last_conflict_fingerprint',
  'last_conflict_payload',
  'payload',
  'updated_at',
];

export type ReconciliationTxContext = {
  payments: PaymentsRepository;
  events: ProviderEventsRepository;
};

export class ProviderEventsRepository {
  constructor(private readonly db: Db) {}

  with(db: Db): ProviderEventsRepository {
    return new ProviderEventsRepository(db);
  }

  async transaction<T>(
    payments: PaymentsRepository,
    work: (ctx: ReconciliationTxContext) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction(async (trx) =>
      work({
        payments: payments.with(trx),
        events: this.with(trx),
      }),
    );
  }

  private eventRows() {
    return this.db<ProviderEventRow>('provider_events');
  }

  async findById(id: string): Promise<ProviderEventRecord | null> {
    const row = await this.eventRows()
      .where({ id })
      .first<ProviderEventRow>(PROVIDER_EVENT_COLUMNS);
    return row ? toProviderEventRecord(row) : null;
  }

  async findByProviderKey(
    provider: PaymentProvider,
    providerEventId: string,
  ): Promise<ProviderEventRecord | null> {
    const row = await this.eventRows()
      .where({ provider, provider_event_id: providerEventId })
      .forUpdate()
      .first<ProviderEventRow>(PROVIDER_EVENT_COLUMNS);
    return row ? toProviderEventRecord(row) : null;
  }

  async listByPaymentId(paymentId: string): Promise<ProviderEventRecord[]> {
    const rows = await this.eventRows()
      .where({ payment_id: paymentId })
      .select<ProviderEventRow[]>(PROVIDER_EVENT_COLUMNS)
      .orderBy([
        { column: 'received_at', order: 'asc' },
        { column: 'id', order: 'asc' },
      ]);
    return rows.map(toProviderEventRecord);
  }

  async listPendingRelay(limit = 100): Promise<ProviderEventRecord[]> {
    const rows = await this.eventRows()
      .where({ relay_status: 'pending' })
      .select<ProviderEventRow[]>(PROVIDER_EVENT_COLUMNS)
      .orderBy([
        { column: 'next_attempt_at', order: 'asc' },
        { column: 'id', order: 'asc' },
      ])
      .limit(limit);
    return rows.map(toProviderEventRecord);
  }

  async insertIfAbsent(
    input: NewProviderEventRecord,
  ): Promise<{ record: ProviderEventRecord; inserted: boolean }> {
    const [inserted] = await this.eventRows()
      .insert({
        id: randomUUID(),
        provider: input.provider,
        provider_event_id: input.providerEventId,
        fingerprint: input.fingerprint,
        event_state: input.eventState,
        provider_order_code: input.providerOrderCode,
        provider_ref: input.providerRef,
        transaction_ref: input.transactionRef,
        amount: input.amount,
        currency: input.currency,
        occurred_at: input.occurredAt,
        received_at: input.receivedAt,
        payment_id: input.paymentId ?? null,
        order_id: input.orderId ?? null,
        reconciliation_status: input.reconciliationStatus ?? 'needs_reconciliation',
        reconciliation_reason: input.reconciliationReason ?? null,
        next_payment_status: input.nextPaymentStatus ?? null,
        relay_status: input.relayStatus ?? 'not_required',
        payload: input.payload,
        updated_at: input.receivedAt,
      })
      .onConflict(['provider', 'provider_event_id'])
      .ignore()
      .returning<ProviderEventRow[]>(PROVIDER_EVENT_COLUMNS);

    if (inserted) {
      return { record: toProviderEventRecord(inserted), inserted: true };
    }

    const existing = await this.findByProviderKey(input.provider, input.providerEventId);
    if (!existing) {
      throw new Error('Failed to resolve conflicting provider event row');
    }

    return { record: existing, inserted: false };
  }

  async completeEvidence(id: string, event: NewProviderEventRecord) {
    const updated = await this.eventRows()
      .where({ id, reconciliation_status: 'missing_data', relay_status: 'not_required' })
      .update({
        event_state: event.eventState,
        occurred_at: event.occurredAt,
        provider_ref: event.providerRef,
        currency: event.currency,
        fingerprint: event.fingerprint,
        payload: event.payload,
      });
    if (updated !== 1) throw new Error('Receipt evidence changed concurrently');
  }

  async updateReconciliation(
    params: UpdateProviderEventReconciliationParams,
  ): Promise<ProviderEventRecord> {
    const [updated] = await this.eventRows()
      .where({ id: params.id })
      .update({
        payment_id: params.paymentId,
        order_id: params.orderId,
        reconciliation_status: params.reconciliationStatus,
        reconciliation_reason: params.reconciliationReason,
        next_payment_status: params.nextPaymentStatus,
        relay_status: params.relayStatus,
        updated_at: params.updatedAt,
      })
      .returning<ProviderEventRow[]>(PROVIDER_EVENT_COLUMNS);

    if (!updated) {
      throw new Error('Provider event row missing during reconciliation update');
    }

    return toProviderEventRecord(updated);
  }

  async recordConflict(
    params: RecordProviderEventConflictParams,
  ): Promise<ProviderEventRecord | null> {
    const [updated] = await this.eventRows()
      .where({ id: params.id })
      .update({
        conflict_count: this.db.raw('conflict_count + 1'),
        last_conflict_at: params.conflictAt,
        last_conflict_fingerprint: params.conflictFingerprint,
        last_conflict_payload: params.conflictPayload,
        updated_at: params.conflictAt,
      })
      .returning<ProviderEventRow[]>(PROVIDER_EVENT_COLUMNS);

    return updated ? toProviderEventRecord(updated) : null;
  }

  async openReconciliationCase(eventId: string, reason: string): Promise<string> {
    return openReconciliation(this.db as Knex.Transaction, eventId, reason);
  }

  async markRelayed(params: {
    id: string;
    relayedAt: Date;
    outcome?: RelayOutcome;
  }): Promise<ProviderEventRecord | null> {
    const [updated] = await this.eventRows()
      .where({ id: params.id, relay_status: 'pending' })
      .update({
        relay_status: 'relayed',
        relayed_at: params.relayedAt,
        relay_outcome: params.outcome ?? 'applied',
        lease_until: null,
        updated_at: params.relayedAt,
      })
      .returning<ProviderEventRow[]>(PROVIDER_EVENT_COLUMNS);

    return updated ? toProviderEventRecord(updated) : null;
  }
}

function toProviderEventRecord(row: ProviderEventRow): ProviderEventRecord {
  return {
    id: row.id,
    provider: row.provider,
    providerEventId: row.provider_event_id,
    fingerprint: row.fingerprint,
    eventState: row.event_state,
    providerOrderCode: row.provider_order_code,
    providerRef: row.provider_ref,
    transactionRef: row.transaction_ref,
    amount: row.amount,
    currency: row.currency,
    occurredAt: row.occurred_at,
    receivedAt: row.received_at,
    paymentId: row.payment_id,
    orderId: row.order_id,
    reconciliationStatus: row.reconciliation_status,
    reconciliationReason: row.reconciliation_reason,
    nextPaymentStatus: row.next_payment_status,
    relayStatus: row.relay_status,
    relayedAt: row.relayed_at,
    relayOutcome: row.relay_outcome,
    conflictCount: row.conflict_count,
    lastConflictAt: row.last_conflict_at,
    lastConflictFingerprint: row.last_conflict_fingerprint,
    lastConflictPayload: row.last_conflict_payload,
    payload: row.payload,
    updatedAt: row.updated_at,
  };
}
