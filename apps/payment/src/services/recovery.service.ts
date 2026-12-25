import type { Logger } from 'pino';
import type { PaymentsRepository } from '../model/payments.repository';
import type { Payment } from '../model/payments.model';
import type { ProviderEventsService } from './provider-events.service';
import {
  GatewayError,
  type GatewayLink,
  type PaymentGateway,
  type CreateLink,
  type PrepareAttempt,
} from './payments.ports';

// Both on-demand and scheduled lookups must persist the same evidence before reporting paid.
export class RecoveryService implements PaymentGateway {
  readonly provider;
  constructor(
    private readonly gateway: PaymentGateway,
    private readonly payments: PaymentsRepository,
    private readonly events: ProviderEventsService,
    private readonly logger: Logger,
  ) {
    this.provider = gateway.provider;
  }
  checkoutDeadline(date: Date) {
    return this.gateway.checkoutDeadline?.(date) ?? date;
  }
  prepareAttempt(input: PrepareAttempt) {
    return this.gateway.prepareAttempt(input);
  }
  async createLink(input: CreateLink) {
    const link = await this.gateway.createLink(input);
    if (link.state === 'paid')
      return (await this.findLink(input.reference)) ?? { ...link, state: 'unknown' as const };
    return link;
  }
  async findLink(reference: string) {
    const payment = await this.payments.findByReference(this.provider, reference);
    if (!payment) throw new GatewayError('unavailable', 'Unmatched payment');
    return (await this.verify(payment, reference, await this.gateway.findLink(reference))).link;
  }
  async cancelLink(reference: string, reason?: string) {
    const payment = await this.payments.findByReference(this.provider, reference);
    if (!payment) throw new GatewayError('unavailable', 'Unmatched payment');
    const link = await this.gateway.cancelLink(reference, reason);
    return (await this.verify(payment, reference, link)).link;
  }
  private async verify(
    payment: Payment,
    reference: string,
    link: GatewayLink | null,
  ): Promise<{ link: GatewayLink | null; verifiedReceipt: boolean }> {
    if (!link) return { link: null, verifiedReceipt: false };
    if (
      link.reference !== reference ||
      link.amount !== payment.amount ||
      (payment.providerRef && link.providerRef !== payment.providerRef)
    ) {
      await this.review(payment, link, 'mismatch');
      throw new GatewayError('unavailable', 'Inconsistent payment details');
    }
    const receipts = link.receipts ?? [];
    const [receipt] = receipts;
    if (!receipt) {
      if (link.state === 'paid' || (link.amountPaid ?? 0) > 0) {
        await this.review(payment, link, 'missing');
        return { link: { ...link, state: 'unknown' as const }, verifiedReceipt: false };
      }
      return { link, verifiedReceipt: false };
    }
    if (
      receipts.length !== 1 ||
      receipt.amount !== payment.amount ||
      (link.amountPaid !== undefined && link.amountPaid !== payment.amount) ||
      (link.amountRemaining !== undefined && link.amountRemaining !== 0) ||
      !receipt.transactionRef ||
      !receipt.occurredAt
    ) {
      await this.review(payment, link, 'ambiguous');
      return { link: { ...link, state: 'in_progress' as const }, verifiedReceipt: false };
    }
    const result = await this.events.ingest({ ...receipt, payload: { source: 'lookup' } });
    if (
      result.event.reconciliationStatus !== 'verified' ||
      result.kind === 'conflict' ||
      result.event.paymentId !== payment.id
    )
      return { link: { ...link, state: 'unknown' as const }, verifiedReceipt: false };
    if (result.payment?.status === 'succeeded') {
      return {
        link: {
          ...link,
          state: 'paid' as const,
          amountPaid: payment.amount,
          amountRemaining: 0,
        },
        verifiedReceipt: true,
      };
    }
    return {
      link: {
        ...link,
        state: 'unknown' as const,
        amountPaid: undefined,
        amountRemaining: undefined,
      },
      verifiedReceipt: true,
    };
  }

  private review(payment: Payment, link: GatewayLink | null, kind: string) {
    return this.events.ingest({
      provider: payment.provider,
      reference: payment.providerOrderCode,
      providerRef: payment.providerRef,
      providerEventId: `lookup:${payment.id}:${kind}:${link?.amountPaid ?? 'unknown'}`,
      state: 'unknown',
      transactionRef: null,
      occurredAt: null,
      currency: 'VND',
      amount: link?.amountPaid ?? null,
    });
  }

  async runBatch() {
    for (let i = 0; i < 10; i++) {
      const claim = await this.payments.claimLookup();
      if (!claim) return;
      const { payment, attempt } = claim;
      const timeLeft = payment.providerExpiresAt.getTime() - Date.now();
      let delay: number | null = timeLeft > 60_000 ? 20 : timeLeft > -60_000 ? 5 : 300;
      try {
        if (!payment.providerOrderCode) {
          await this.review(payment, null, 'missing_reference');
          delay = null;
        } else {
          const { link, verifiedReceipt } = await this.verify(
            payment,
            payment.providerOrderCode,
            await this.gateway.findLink(payment.providerOrderCode),
          );
          if (
            verifiedReceipt ||
            link?.state === 'paid' ||
            (link &&
              ['failed', 'expired'].includes(link.state) &&
              link.amountPaid === 0 &&
              payment.status !== 'succeeded' &&
              timeLeft <= -60_000)
          )
            delay = null;
          else if (timeLeft < -3600_000) {
            await this.review(payment, link, 'unresolved');
            delay = null;
          }
        }
      } catch {
        this.logger.warn({ paymentId: payment.id, attempt }, 'Payment lookup failed');
        if (timeLeft < -3600_000) {
          await this.review(payment, null, 'lookup_failed');
          delay = null;
        }
      }
      await this.payments.scheduleLookup(payment.id, attempt, delay);
    }
  }
}
