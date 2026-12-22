import { randomUUID } from 'node:crypto';
import type { PaymentsRepository } from '@/model/payments.repository';
import type { ProviderEventRecord } from '@/model/provider-events.model';
import type {
  ProviderEventsRepository,
  ReconciliationTxContext,
} from '@/model/provider-events.repository';
import type { FakePaymentsRepository } from './payments.repository';

export type FakeReconciliationCase = {
  id: string;
  eventId: string;
  reason: string;
};

export type FakeProviderEventsRepository = ProviderEventsRepository & {
  readonly events: ProviderEventRecord[];
  readonly reconciliations: FakeReconciliationCase[];
};

export function createFakeProviderEventsRepository(
  initialEvents: readonly ProviderEventRecord[] = [],
): FakeProviderEventsRepository {
  const events: ProviderEventRecord[] = initialEvents.map(cloneEvent);
  const reconciliations: FakeReconciliationCase[] = [];
  let mutex: Promise<void> = Promise.resolve();

  const fake = {
    events,
    reconciliations,

    with(): ProviderEventsRepository {
      return fake as unknown as ProviderEventsRepository;
    },

    async transaction<T>(
      payments: PaymentsRepository,
      work: (ctx: ReconciliationTxContext) => Promise<T>,
    ): Promise<T> {
      const previous = mutex;
      let release!: () => void;
      mutex = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;

      const eventsSnapshot = events.map(cloneEvent);
      const reconciliationsSnapshot = reconciliations.map((item) => ({ ...item }));
      const fakePayments = isFakePaymentsRepository(payments) ? payments : null;
      const paymentsSnapshot = fakePayments
        ? fakePayments.payments.map((p) => ({
            ...p,
            expiresAt: new Date(p.expiresAt),
            createdAt: new Date(p.createdAt),
            updatedAt: new Date(p.updatedAt),
          }))
        : null;

      try {
        return await work({
          payments,
          events: fake.with(),
        });
      } catch (error) {
        events.splice(0, events.length, ...eventsSnapshot);
        reconciliations.splice(0, reconciliations.length, ...reconciliationsSnapshot);
        if (fakePayments && paymentsSnapshot) {
          fakePayments.restorePayments(paymentsSnapshot);
        }
        throw error;
      } finally {
        release();
      }
    },

    async findById(id) {
      const found = events.find((item) => item.id === id);
      return found ? cloneEvent(found) : null;
    },

    async findByProviderKey(provider, providerEventId) {
      const found = events.find(
        (item) => item.provider === provider && item.providerEventId === providerEventId,
      );
      return found ? cloneEvent(found) : null;
    },

    async listByPaymentId(paymentId) {
      return events
        .filter((item) => item.paymentId === paymentId)
        .sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime() || a.id.localeCompare(b.id))
        .map(cloneEvent);
    },

    async listPendingRelay(limit = 100) {
      return events
        .filter((item) => item.relayStatus === 'pending')
        .sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime() || a.id.localeCompare(b.id))
        .slice(0, limit)
        .map(cloneEvent);
    },

    async insertIfAbsent(input) {
      const existing = events.find(
        (item) =>
          item.provider === input.provider && item.providerEventId === input.providerEventId,
      );
      if (existing) {
        return { record: cloneEvent(existing), inserted: false };
      }

      const created: ProviderEventRecord = {
        id: randomUUID(),
        provider: input.provider,
        providerEventId: input.providerEventId,
        fingerprint: input.fingerprint,
        eventState: input.eventState,
        providerOrderCode: input.providerOrderCode,
        providerRef: input.providerRef,
        transactionRef: input.transactionRef,
        amount: input.amount,
        currency: input.currency,
        occurredAt: input.occurredAt ? new Date(input.occurredAt) : null,
        receivedAt: new Date(input.receivedAt),
        paymentId: input.paymentId ?? null,
        orderId: input.orderId ?? null,
        reconciliationStatus: input.reconciliationStatus ?? 'needs_reconciliation',
        reconciliationReason: input.reconciliationReason ?? null,
        nextPaymentStatus: input.nextPaymentStatus ?? null,
        relayStatus: input.relayStatus ?? 'not_required',
        relayedAt: null,
        relayOutcome: null,
        conflictCount: 0,
        lastConflictAt: null,
        lastConflictFingerprint: null,
        lastConflictPayload: null,
        payload: structuredClone(input.payload),
        updatedAt: new Date(input.receivedAt),
      };
      events.push(created);
      return { record: cloneEvent(created), inserted: true };
    },

    async completeEvidence(id, input) {
      const target = events.find((item) => item.id === id)!;
      Object.assign(target, {
        eventState: input.eventState,
        occurredAt: input.occurredAt,
        providerRef: input.providerRef,
        currency: input.currency,
        fingerprint: input.fingerprint,
        payload: input.payload,
      });
    },
    async updateReconciliation(params) {
      const target = events.find((item) => item.id === params.id);
      if (!target) {
        throw new Error('Provider event row missing during reconciliation update');
      }

      target.paymentId = params.paymentId;
      target.orderId = params.orderId;
      target.reconciliationStatus = params.reconciliationStatus;
      target.reconciliationReason = params.reconciliationReason;
      target.nextPaymentStatus = params.nextPaymentStatus;
      target.relayStatus = params.relayStatus;
      target.updatedAt = new Date(params.updatedAt);
      return cloneEvent(target);
    },

    async recordConflict(params) {
      const target = events.find((item) => item.id === params.id);
      if (!target) {
        return null;
      }

      target.conflictCount += 1;
      target.lastConflictAt = new Date(params.conflictAt);
      target.lastConflictFingerprint = params.conflictFingerprint;
      target.lastConflictPayload = structuredClone(params.conflictPayload);
      target.updatedAt = new Date(params.conflictAt);
      return cloneEvent(target);
    },

    async openReconciliationCase(eventId, reason) {
      const existing = reconciliations.find((item) => item.eventId === eventId);
      if (existing) return existing.id;
      const target = events.find((item) => item.id === eventId);
      if (!target) {
        throw new Error('Missing provider event for reconciliation');
      }
      const created = { id: randomUUID(), eventId, reason };
      reconciliations.push(created);
      return created.id;
    },

    async markRelayed(params) {
      const target = events.find((item) => item.id === params.id && item.relayStatus === 'pending');
      if (!target) {
        return null;
      }

      target.relayStatus = 'relayed';
      target.relayedAt = new Date(params.relayedAt);
      target.relayOutcome = params.outcome ?? 'applied';
      target.updatedAt = new Date(params.relayedAt);
      return cloneEvent(target);
    },
  } satisfies Pick<FakeProviderEventsRepository, keyof FakeProviderEventsRepository>;

  return fake as unknown as FakeProviderEventsRepository;
}

function isFakePaymentsRepository(repo: PaymentsRepository): repo is FakePaymentsRepository {
  return 'restorePayments' in repo && typeof repo.restorePayments === 'function';
}

function cloneEvent(record: ProviderEventRecord): ProviderEventRecord {
  return {
    ...record,
    occurredAt: record.occurredAt ? new Date(record.occurredAt) : null,
    receivedAt: new Date(record.receivedAt),
    relayedAt: record.relayedAt ? new Date(record.relayedAt) : null,
    lastConflictAt: record.lastConflictAt ? new Date(record.lastConflictAt) : null,
    lastConflictPayload: record.lastConflictPayload
      ? structuredClone(record.lastConflictPayload)
      : null,
    payload: structuredClone(record.payload),
    updatedAt: new Date(record.updatedAt),
  };
}
