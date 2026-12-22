import { BadRequestException } from '@repo/backend';
import type { Logger } from 'pino';
import type { Payment, PaymentProvider } from '../model/payments.model';
import type { PaymentsRepository } from '../model/payments.repository';
import type { ProviderEventRecord, RelayOutcome } from '../model/provider-events.model';
import type { ProviderEventsRepository } from '../model/provider-events.repository';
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

    return this.eventsRepository.transaction(
      this.paymentsRepository,
      async ({ payments, events }) => {
        const { record, inserted } = await events.insertIfAbsent({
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
        });

        if (!inserted) {
          if (record.fingerprint === event.fingerprint) {
            const matchedPayment = record.paymentId
              ? await payments.findById(record.paymentId)
              : null;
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
          receivedAt,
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
                receivedAt,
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
      },
    );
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
