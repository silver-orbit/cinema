import { ConflictException, ResourceNotFoundException, BadRequestException } from '@repo/backend';
import type { Logger } from 'pino';
import type { Payment, PaymentProvider } from '../model/payments.model';
import type { PaymentsRepository } from '../model/payments.repository';
import type { ProviderEventRecord, RelayOutcome } from '../model/provider-events.model';
import type {
  ReconciliationTxContext,
  ProviderEventsRepository,
} from '../model/provider-events.repository';
import {
  normalizeProviderEventInput,
  type NormalizedProviderEvent,
  type ProviderEventInput,
  type VerifiedWebhook,
} from './payments.ports';
import { reconcileProviderEvent } from './provider-events.policy';

export type IngestProviderEventResult =
  | {
      kind: 'processed';
      event: ProviderEventRecord;
      payment: Payment | null;
    }
  | {
      kind: 'duplicate';
      event: ProviderEventRecord;
      payment: Payment | null;
    }
  | {
      kind: 'conflict';
      event: ProviderEventRecord;
      payment: null;
    };

export type HandleVerifiedWebhookResult =
  | {
      kind: 'probe';
      provider: PaymentProvider;
      reference: string | null;
    }
  | IngestProviderEventResult;

export class ProviderEventsService {
  constructor(
    private readonly paymentsRepository: PaymentsRepository,
    private readonly eventsRepository: ProviderEventsRepository,
    private readonly logger: Logger,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async handleVerifiedWebhook(verified: VerifiedWebhook): Promise<HandleVerifiedWebhookResult> {
    if (verified.kind === 'probe') {
      this.logger.info(
        { provider: verified.provider, reference: verified.reference },
        'Accepted payment provider webhook connectivity probe',
      );
      return verified;
    }

    return this.ingest(verified.event);
  }

  /**
   * HTTP-independent entry point for persisting and reconciling a normalized provider event.
   * Performs zero network calls inside the database transaction.
   */
  async ingest(
    input: ProviderEventInput | NormalizedProviderEvent,
  ): Promise<IngestProviderEventResult> {
    const event = normalizeProviderEventInput(input);
    if (!event.providerEventId) {
      throw new BadRequestException({ message: 'Provider event ID must not be empty' });
    }

    const receivedAt = this.clock();

    return this.eventsRepository.transaction(this.paymentsRepository, (ctx) =>
      this.persist(ctx, event, receivedAt),
    );
  }

  async settleMock(id: string, status: 'succeeded' | 'failed', occurredAt?: Date) {
    return this.eventsRepository.transaction(this.paymentsRepository, async (ctx) => {
      const payment = await ctx.payments.mockForUpdate(id);
      if (!payment) throw new ResourceNotFoundException();
      if (occurredAt) {
        if (status !== 'succeeded')
          throw new BadRequestException({
            message: 'occurredAt is only allowed when status is succeeded',
          });
        const event = normalizeProviderEventInput({
          provider: 'mock',
          providerEventId: 'mock:' + id,
          reference: payment.providerOrderCode,
          providerRef: payment.providerRef ?? id,
          transactionRef: id,
          amount: payment.amount,
          currency: 'VND',
          state: 'paid',
          occurredAt,
          payload: {
            source: 'mock',
            paymentId: id,
            status,
            amount: payment.amount,
            occurredAt: occurredAt.toISOString(),
          },
        });
        const result = await this.persist(ctx, event, await ctx.payments.now());
        if (result.kind === 'conflict')
          throw new ConflictException({
            message: 'Mock payment result conflicts with an existing event',
          });
        if (result.event.reconciliationStatus !== 'verified')
          throw new ConflictException({ message: 'Mock payment could not be settled' });
        return result.payment ?? payment;
      }
      if (payment.status === status) return payment;
      const now = await ctx.payments.now();
      if (payment.status !== 'pending' || now >= payment.providerExpiresAt)
        throw new ConflictException({ message: 'Mock payment has expired or already settled' });
      const amount = status === 'succeeded' ? payment.amount : 0;
      const event = normalizeProviderEventInput({
        provider: 'mock',
        providerEventId: 'mock:' + id,
        reference: payment.providerOrderCode,
        providerRef: payment.providerRef ?? id,
        transactionRef: status === 'succeeded' ? id : null,
        amount,
        currency: 'VND',
        state: status === 'succeeded' ? 'paid' : 'failed',
        occurredAt: now,
        payload: {
          source: 'mock',
          paymentId: id,
          status,
          amount,
          occurredAt: now.toISOString(),
        },
      });
      const result = await this.persist(ctx, event, now);
      if (result.payment?.status !== status)
        throw new ConflictException({ message: 'Mock payment could not be settled' });
      return result.payment;
    });
  }

  private async persist(
    { payments, events }: ReconciliationTxContext,
    event: NormalizedProviderEvent,
    receivedAt: Date,
  ): Promise<IngestProviderEventResult> {
    const evidence = {
      provider: event.provider,
      providerEventId: event.providerEventId,
      fingerprint: event.fingerprint,
      eventState: event.state,
      providerOrderCode: event.reference,
      providerRef: event.providerRef,
      transactionRef: event.transactionRef,
      amount: event.amount,
      currency: event.currency,
      occurredAt: event.occurredAt,
      receivedAt,
      payload: event.payload,
    };
    const { record, inserted } = await events.insertIfAbsent(evidence);
    if (!inserted && canCompleteEvidence(record, event)) {
      await events.completeEvidence(record.id, {
        ...evidence,
        payload: { ...record.payload, source: 'lookup', originalFingerprint: record.fingerprint },
      });
    } else if (!inserted) {
      // Signed webhook and lookup have different wire formats for the same receipt.
      const sameReceipt =
        record.transactionRef !== null &&
        record.transactionRef === event.transactionRef &&
        record.eventState === event.state &&
        record.providerOrderCode === event.reference &&
        record.providerRef === event.providerRef &&
        record.amount === event.amount &&
        record.currency === event.currency &&
        record.occurredAt?.getTime() === event.occurredAt?.getTime() &&
        (record.payload.source === 'lookup' || event.payload.source === 'lookup');
      if (
        record.fingerprint === event.fingerprint ||
        record.payload.originalFingerprint === event.fingerprint ||
        sameReceipt
      ) {
        const matchedPayment = record.paymentId ? await payments.findById(record.paymentId) : null;
        return {
          kind: 'duplicate',
          event: record,
          payment: matchedPayment,
        };
      }

      const conflicted =
        (await events.recordConflict({
          id: record.id,
          conflictFingerprint: event.fingerprint,
          conflictPayload: event.payload,
          conflictAt: receivedAt,
        })) ?? record;

      this.logger.warn(
        {
          eventId: conflicted.id,
          provider: event.provider,
          providerEventId: event.providerEventId,
          conflictCount: conflicted.conflictCount,
        },
        'Conflicting payload detected for existing provider event ID',
      );

      return {
        kind: 'conflict',
        event: conflicted,
        payment: null,
      };
    }

    let payment = await payments.findForUpdateByEventRef({
      provider: event.provider,
      reference: event.reference,
      providerRef: event.providerRef,
    });

    const priorEvents = payment
      ? (await events.listByPaymentId(payment.id)).filter((item) => item.id !== record.id)
      : [];

    let decision = reconcileProviderEvent({
      event,
      payment,
      priorEvents,
    });

    if (decision.paymentTransition && payment) {
      const transitioned = await payments.applyEventTransition({
        id: payment.id,
        providerRef: decision.paymentTransition.providerRef,
        status: decision.paymentTransition.status,
        updatedAt: receivedAt,
      });

      if (transitioned) {
        payment = transitioned;
      } else {
        const latest = await payments.findById(payment.id);
        if (latest && latest.status !== 'pending') {
          payment = latest;
          decision = reconcileProviderEvent({
            event,
            payment: latest,
            priorEvents,
          });
        } else {
          decision = {
            paymentTransition: null,
            reconciliationStatus: 'needs_reconciliation',
            reconciliationReason: 'provider_ref_conflict',
            nextPaymentStatus: null,
            relayStatus: 'not_required',
          };
        }
      }
    }

    const finalized = await events.updateReconciliation({
      id: record.id,
      paymentId: payment?.id ?? null,
      orderId: payment?.orderId ?? null,
      reconciliationStatus: decision.reconciliationStatus,
      reconciliationReason: decision.reconciliationReason,
      nextPaymentStatus: decision.nextPaymentStatus,
      relayStatus: decision.relayStatus,
      updatedAt: receivedAt,
    });

    if (
      finalized.reconciliationStatus === 'needs_reconciliation' ||
      finalized.reconciliationStatus === 'missing_data' ||
      finalized.reconciliationStatus === 'partial_payment'
    ) {
      await events.openReconciliationCase(
        finalized.id,
        finalized.reconciliationReason ?? finalized.reconciliationStatus,
      );
      this.logger.warn(
        {
          eventId: finalized.id,
          provider: finalized.provider,
          providerEventId: finalized.providerEventId,
          paymentId: finalized.paymentId,
          orderId: finalized.orderId,
          reconciliationStatus: finalized.reconciliationStatus,
          reconciliationReason: finalized.reconciliationReason,
        },
        'Provider event requires reconciliation or follow-up',
      );
    }

    return {
      kind: 'processed',
      event: finalized,
      payment,
    };
  }

  async listPendingRelay(limit?: number): Promise<ProviderEventRecord[]> {
    return this.eventsRepository.listPendingRelay(limit);
  }

  async markRelayed(
    id: string,
    outcome: RelayOutcome = 'applied',
  ): Promise<ProviderEventRecord | null> {
    return this.eventsRepository.markRelayed({ id, relayedAt: this.clock(), outcome });
  }
}

function canCompleteEvidence(record: ProviderEventRecord, event: NormalizedProviderEvent) {
  return (
    event.payload.source === 'lookup' &&
    record.reconciliationStatus === 'missing_data' &&
    record.relayStatus === 'not_required' &&
    record.conflictCount === 0 &&
    record.transactionRef !== null &&
    record.transactionRef === event.transactionRef &&
    (record.eventState === 'paid' ||
      (record.eventState === 'unknown' && record.payload.code === '00' && !record.currency)) &&
    event.state === 'paid' &&
    record.providerOrderCode === event.reference &&
    record.amount === event.amount &&
    event.occurredAt !== null &&
    event.currency === 'VND' &&
    event.providerRef !== null &&
    (!record.occurredAt || record.occurredAt.getTime() === event.occurredAt.getTime()) &&
    (!record.providerRef || record.providerRef === event.providerRef) &&
    (!record.currency || record.currency === event.currency)
  );
}
