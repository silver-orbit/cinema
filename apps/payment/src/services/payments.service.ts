import {
  ConflictException,
  GatewayTimeoutException,
  ServiceUnavailableException,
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
import { missingLink, reconcile, settled, type Decision, type Failure } from './payments.policy';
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
    let expiresAt = new Date(input.expiresAt);
    for (const previous of history) {
      this.checkPayment(previous, input.amount);
      if (previous.expiresAt < expiresAt) expiresAt = previous.expiresAt;
    }
    let active = history.find((p) => p.status === 'pending' || p.status === 'succeeded');
    // A legacy terminal status alone does not establish that no money arrived.
    if (!active && history[0]) {
      this.requireLive(expiresAt);
      const last = history[0];
      const remote = await this.lookup(last);
      if (!remote || reconcile(last, remote, 'lookup', false).outcome.kind !== 'next')
        throw unavailable('Previous payment could not be verified as unpaid');
    }
    for (let depth = 0; ; depth++) {
      checkDepth(depth);
      let created = false;
      if (!active) {
        const reserved = await this.reserve(input, expiresAt, history.length);
        active = reserved.payment;
        created = reserved.created;
      }
      const payment: Payment = active;
      this.checkPayment(payment, input.amount);
      if (payment.expiresAt < expiresAt) expiresAt = payment.expiresAt;
      if (payment.status === 'succeeded') {
        const result = settled(payment);
        if (result) return result;
        const remote = await this.lookup(payment);
        if (
          remote?.checkoutUrl &&
          remote.reference === payment.providerOrderCode &&
          (!payment.providerRef || remote.providerRef === payment.providerRef)
        ) {
          return {
            paymentId: payment.id,
            status: 'succeeded',
            checkoutUrl: remote.checkoutUrl,
          };
        }
        throw unavailable('Succeeded payment is missing checkout URL');
      }

      const deadline = this.deadline(expiresAt);
      const decision = created
        ? await this.issue(payment, expiresAt)
        : await this.resolveLink(payment, expiresAt);
      let saved = await this.apply(payment, decision);
      if (!saved && decision.write?.status === 'succeeded') {
        // A competing pending write must not discard a verified settlement.
        const latest = await this.repository.findById(payment.id);
        if (
          latest?.status === 'pending' &&
          (!latest.providerRef || latest.providerRef === decision.write.providerRef)
        ) {
          this.checkPayment(latest, input.amount);
          saved = await this.apply(latest, decision);
        }
      }
      if (!saved) {
        const latest = await this.repository.findById(payment.id);
        if (!latest) throw unavailable('Payment record missing after concurrent update');
        this.checkPayment(latest, input.amount);
        if (latest.status === 'succeeded') {
          active = latest;
          continue;
        }
        if (latest.status !== 'pending') throw unavailable('Payment state changed concurrently');
        // Reconcile a changed pending row again. Never trust another request's cached URL.
        active = latest;
        continue;
      }
      const { outcome } = decision;
      if (outcome.kind === 'return') {
        if (saved.status === 'pending' && deadline <= this.clock())
          throw new PaymentOrderExpiredException();
        return {
          paymentId: saved.id,
          status: saved.status,
          checkoutUrl: outcome.url,
          ...(saved.status === 'pending' && deadline.getTime() !== Date.parse(input.expiresAt)
            ? { checkoutExpiresAt: deadline.toISOString() }
            : {}),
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

  private deadline(expiresAt: Date) {
    const effective = this.gateway.checkoutDeadline?.(expiresAt);
    return effective && effective < expiresAt ? effective : expiresAt;
  }

  private requireLive(expiresAt: Date) {
    const now = this.clock();
    if (!(this.deadline(expiresAt) > now)) throw new PaymentOrderExpiredException();
    return now;
  }

  private checkPayment(payment: Payment, amount: number) {
    if (payment.amount !== amount) throw new PaymentAmountMismatchException();
    if (payment.provider !== this.gateway.provider)
      throw unavailable('Payment provider unavailable');
  }

  // Collisions consume candidate references, not the concurrent-write recovery budget.
  private async reserve(input: CreatePaymentInput, expiresAt: Date, expectedAttempts: number) {
    const { orderId, amount } = input;
    for (let offset = 0; offset < MAX_CODE_CANDIDATES; offset++) {
      try {
        const now = this.requireLive(expiresAt);
        const { reference } = this.gateway.prepareAttempt({
          orderId,
          amount,
          expiresAt,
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
    const expired = this.deadline(expiresAt) <= this.clock();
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
        expiresAt,
        now,
      });
      return reconcile(payment, link, 'create', this.deadline(expiresAt) <= this.clock());
    } catch (error) {
      if (error instanceof GatewayError && error.kind === 'duplicate') {
        const found = await this.lookup(payment);
        if (found)
          return reconcile(payment, found, 'lookup', this.deadline(expiresAt) <= this.clock());
      }
      throw this.gatewayFailure(error, orderId);
    }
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
