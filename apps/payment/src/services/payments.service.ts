import {
  ConflictException,
  GatewayTimeoutException,
  ServiceUnavailableException,
  type CancelPaymentDto,
  type CreatePaymentBody,
  type CreatePaymentDto,
} from '@repo/backend';
import type { Logger } from 'pino';
import type { Payment } from '../model/payments.model';
import type { PaymentsRepository } from '../model/payments.repository';
import {
  PaymentAmountMismatchException,
  PaymentOrderExpiredException,
  ProviderOrderCodeCollisionException,
} from '../payments.errors';
import {
  missingLink,
  reconcile,
  resolvePaymentDeadlines,
  settled,
  type PaymentDeadlines,
  type Decision,
  type Failure,
} from './payments.policy';
import { GatewayError, type PaymentGateway } from './payments.ports';

const MAX_CODE_CANDIDATES = 5;
const MAX_RECOVERY_DEPTH = 3;
export type CreatePaymentResult = CreatePaymentDto;
export type CreatePaymentInput = CreatePaymentBody;

export class PaymentsService {
  constructor(
    private readonly repository: PaymentsRepository,
    private readonly gateway: PaymentGateway,
    private readonly logger: Logger,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async createCheckout(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    const history = await this.repository.attempts(input.orderId);
    if (history.length && (await this.repository.hasUnresolvedReceipt(input.orderId)))
      throw unavailable('Payment requires review');
    for (const previous of history) this.checkPayment(previous, input.amount);
    const normalize = this.gateway.checkoutDeadline?.bind(this.gateway);
    let deadlines = resolvePaymentDeadlines(input, history, normalize);
    const latestAttempt = history[0];
    let active = history.find((p) => p.status === 'pending' || p.status === 'succeeded');
    // A legacy terminal status alone does not establish that no money arrived.
    if (!active && latestAttempt) {
      this.requireLive(deadlines.expiresAt);
      const remote = await this.lookup(latestAttempt);
      if (!remote || reconcile(latestAttempt, remote, 'lookup', false).outcome.kind !== 'next')
        throw unavailable('Previous payment could not be verified as unpaid');
    }
    for (let depth = 0; ; depth++) {
      checkDepth(depth);
      let created = false;
      if (!active) {
        const reserved = await this.reserve(input, deadlines, history.length);
        active = reserved.payment;
        created = reserved.created;
      }
      const payment: Payment = active;
      this.checkPayment(payment, input.amount);
      // Another request may have won the first reservation after our history read.
      if (!latestAttempt && !created)
        deadlines = resolvePaymentDeadlines(input, [payment], normalize);
      const { expiresAt } = deadlines;
      if (payment.status === 'succeeded') {
        this.requireLive(expiresAt);
        const result = settled(payment);
        if (result) return result;
        const remote = await this.lookup(payment);
        this.requireLive(expiresAt);
        if (
          remote?.checkoutUrl &&
          remote.reference === payment.providerOrderCode &&
          (!payment.providerRef || remote.providerRef === payment.providerRef)
        ) {
          return {
            paymentId: payment.id,
            status: 'succeeded',
            checkoutUrl: remote.checkoutUrl,
            qr: null,
          };
        }
        throw unavailable('Succeeded payment is missing checkout URL');
      }

      const decision = created
        ? await this.issue(payment, expiresAt)
        : await this.resolveLink(payment, expiresAt);
      const saved = await this.saveDecision(payment, decision);
      if (!saved) {
        const latest = await this.repository.findById(payment.id);
        if (!latest) throw unavailable('Payment record missing after concurrent update');
        this.checkPayment(latest, input.amount);
        if (latest.status !== 'pending' && latest.status !== 'succeeded')
          throw unavailable('Payment state changed concurrently');
        // Reconcile a changed pending row again. Never trust another request's cached URL.
        active = latest;
        continue;
      }
      const { outcome } = decision;
      if (outcome.kind === 'return') {
        if (
          saved.status === 'pending' &&
          (await this.repository.hasUnresolvedReceipt(input.orderId))
        )
          throw unavailable('Payment requires review');
        this.requireLive(expiresAt);
        return {
          paymentId: saved.id,
          status: saved.status,
          checkoutUrl: outcome.url,
          ...(saved.status === 'pending' && expiresAt.getTime() < Date.parse(input.expiresAt)
            ? { checkoutExpiresAt: expiresAt.toISOString() }
            : {}),
          qr: saved.status === 'pending' ? saved.qr : null,
        };
      }
      if (outcome.kind === 'error') {
        this.logger.warn(
          {
            paymentId: payment.id,
            orderId: payment.orderId,
            provider: payment.provider,
            reason: outcome.reason,
          },
          'Payment reconciliation rejected',
        );
        throw reconciliationError(outcome.reason);
      }
      active = undefined;
    }
  }

  async cancelOrderPayment(orderId: string): Promise<CancelPaymentDto> {
    const history = await this.repository.attempts(orderId);
    if (history.length === 0) return { outcome: 'cancelled' };
    if (history.some((p) => p.status === 'succeeded')) return { outcome: 'paid' };
    if (await this.repository.hasUnresolvedReceipt(orderId)) return { outcome: 'unknown' };

    const active = history.find((p) => p.status === 'pending');
    if (!active) return { outcome: 'cancelled' };
    if (active.provider !== this.gateway.provider) {
      this.logger.warn(
        { orderId, provider: active.provider, activeGateway: this.gateway.provider },
        'Cannot cancel payment for mismatched provider',
      );
      return { outcome: 'unknown' };
    }

    if (active.providerOrderCode !== null) {
      let link;
      try {
        link = await this.gateway.cancelLink(active.providerOrderCode, 'Order cancelled');
      } catch (error) {
        this.logger.warn(
          {
            orderId,
            paymentId: active.id,
            provider: active.provider,
            kind: error instanceof GatewayError ? error.kind : 'unexpected',
          },
          'Payment cancel gateway call failed',
        );
        return { outcome: 'unknown' };
      }

      if (link !== null) {
        if (link.state === 'paid') return { outcome: 'paid' };
        const isConfirmedZeroCancelled =
          (link.state === 'failed' || link.state === 'expired') && link.amountPaid === 0;
        if (!isConfirmedZeroCancelled) {
          this.logger.warn(
            { orderId, paymentId: active.id, state: link.state },
            'Payment cancel returned non-terminal or ambiguous state',
          );
          return { outcome: 'unknown' };
        }
      }
    }

    const outcome = await this.repository.cancelActiveForOrder(orderId, active.id, this.clock());
    return { outcome };
  }

  private requireLive(expiresAt: Date) {
    const now = this.clock();
    if (!(expiresAt > now)) throw new PaymentOrderExpiredException();
    return now;
  }

  private checkPayment(payment: Payment, amount: number) {
    if (payment.amount !== amount) throw new PaymentAmountMismatchException();
    if (payment.provider !== this.gateway.provider)
      throw unavailable('Payment provider unavailable');
  }

  // Collisions consume candidate references, not the concurrent-write recovery budget.
  private async reserve(
    input: CreatePaymentInput,
    { expiresAt, providerExpiresAt }: PaymentDeadlines,
    expectedAttempts: number,
  ) {
    const { orderId, amount } = input;
    for (let offset = 0; offset < MAX_CODE_CANDIDATES; offset++) {
      try {
        const now = this.requireLive(expiresAt);
        const { reference } = this.gateway.prepareAttempt({
          orderId,
          amount,
          expiresAt: providerExpiresAt,
          now,
          attempt: expectedAttempts + offset,
        });
        return await this.repository.createOrFindActive({
          expectedAttempts,
          orderId,
          amount,
          provider: this.gateway.provider,
          providerOrderCode: reference,
          expiresAt,
          providerExpiresAt,
        });
      } catch (error) {
        if (error instanceof ProviderOrderCodeCollisionException) continue;
        if (error instanceof GatewayError) throw this.gatewayFailure(error, orderId);
        throw error;
      }
    }
    throw unavailable('Unable to allocate unique provider order code');
  }

  private async resolveLink(payment: Payment, expiresAt: Date): Promise<Decision> {
    const remote = await this.lookup(payment);
    const expired = expiresAt <= this.clock();
    if (remote) return reconcile(payment, remote, 'lookup', expired);
    const missing = missingLink(payment, expired);
    if (missing) return missing;
    const current = await this.repository.findById(payment.id);
    if (current?.revision !== payment.revision) throw unavailable('Payment changed during lookup');
    return this.issue(payment, expiresAt);
  }

  private async lookup(payment: Payment) {
    if (payment.providerOrderCode === null) return null;
    try {
      return await this.gateway.findLink(payment.providerOrderCode);
    } catch (error) {
      throw this.gatewayFailure(error, payment.orderId);
    }
  }

  private async issue(payment: Payment, expiresAt: Date): Promise<Decision> {
    const { id, orderId, amount, providerOrderCode: reference } = payment;
    if (reference === null) throw unavailable('Payment record is missing provider order code');
    const now = this.requireLive(expiresAt);
    try {
      const link = await this.gateway.createLink({
        paymentId: id,
        orderId,
        reference,
        amount,
        expiresAt: payment.providerExpiresAt,
        now,
      });
      return reconcile(payment, link, 'create', expiresAt <= this.clock());
    } catch (error) {
      if (error instanceof GatewayError && error.kind === 'duplicate') {
        const found = await this.lookup(payment);
        if (found) return reconcile(payment, found, 'lookup', expiresAt <= this.clock());
      }
      throw this.gatewayFailure(error, orderId);
    }
  }

  private async saveDecision(payment: Payment, decision: Decision) {
    const saved = await this.apply(payment, decision);
    if (saved || decision.write?.status !== 'succeeded') return saved;

    // A competing pending write must not discard a verified settlement.
    const latest = await this.repository.findById(payment.id);
    if (
      latest?.status !== 'pending' ||
      (latest.providerRef && latest.providerRef !== decision.write.providerRef)
    )
      return null;
    this.checkPayment(latest, payment.amount);
    return this.apply(latest, decision);
  }

  private async apply(payment: Payment, { write }: Decision) {
    if (!write) return payment;
    const fields = {
      revision: payment.revision,
      id: payment.id,
      status: write.status,
      updatedAt: this.clock(),
    };
    if (write.kind === 'status') return this.repository.updateStatus(fields);
    // Concurrent retries that verified the same link need not invalidate each other's revision.
    if (
      write.status === 'pending' &&
      write.checkoutUrl &&
      write.providerRef === payment.providerRef &&
      write.checkoutUrl === payment.checkoutUrl
    ) {
      const current = await this.repository.findById(payment.id);
      return current?.revision === payment.revision ? current : null;
    }
    return this.repository.attachProviderLink({
      ...fields,
      providerRef: write.providerRef,
      checkoutUrl: write.checkoutUrl,
      qr: write.qr,
    });
  }

  private gatewayFailure(error: unknown, orderId: string) {
    if (error instanceof GatewayError) {
      this.logger.warn(
        { orderId, provider: this.gateway.provider, kind: error.kind, ...error.meta },
        'Payment gateway failure',
      );
      if (error.kind === 'expired') return new PaymentOrderExpiredException();
      if (error.kind === 'timeout')
        return new GatewayTimeoutException({ message: 'Payment provider timed out' });
      if (error.kind === 'config') return unavailable('Payment provider misconfigured');
    } else this.logger.error({ orderId }, 'Unexpected payment gateway failure');
    return unavailable('Payment provider unavailable');
  }
}

function unavailable(message: string) {
  return new ServiceUnavailableException({ message });
}

function checkDepth(depth: number) {
  if (depth > MAX_RECOVERY_DEPTH) throw unavailable('Unable to settle concurrent payment updates');
}

function reconciliationError(reason: Failure) {
  switch (reason) {
    case 'missing_link':
      return unavailable('Existing payment link could not be verified on provider');
    case 'pending_expired':
      return new PaymentOrderExpiredException();
    case 'in_progress':
      return new ConflictException({
        message: 'Existing payment is currently being processed or partially paid on provider',
      });
    case 'unknown':
      return unavailable('Payment provider returned an unrecognized or incomplete payment state');
    case 'unexpected_initial_state':
      return unavailable('Payment provider returned an unexpected payment state');
    default:
      return unavailable('Reconciled payment link failed verification');
  }
}
