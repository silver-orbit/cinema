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
import { missingLink, reconcile, reusable, type Decision, type Failure } from './payments.policy';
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
    let now = this.clock();
    let active = await this.repository.findActiveByOrderId(input.orderId);
    let depth = 0;
    for (;;) {
      let decision: Decision;
      let payment: Payment;
      if (active) {
        payment = active;
        this.checkPayment(payment, input.amount);
        const result = reusable(payment, now);
        if (result) return result;
        if (payment.status === 'succeeded')
          throw unavailable('Succeeded payment is missing checkout URL');
        decision = await this.resolveLink(payment, payment.expiresAt <= now);
      } else {
        checkDepth(depth);
        const reserved = await this.reserve(input, now);
        payment = reserved.payment;
        if (!reserved.created) {
          active = payment;
          depth++;
          now = this.clock();
          continue;
        }
        decision = await this.issue(payment);
      }

      const saved = await this.apply(payment, decision);
      if (!saved) {
        // A conditional write lost. Only return a fully resolved winner.
        checkDepth(++depth);
        const latest = await this.repository.findById(payment.id);
        if (!latest) throw unavailable('Payment record missing after concurrent update');
        this.checkPayment(latest, input.amount);
        if (latest.status === 'pending' || latest.status === 'succeeded') {
          const result = reusable(latest, this.clock());
          if (result) return result;
          throw unavailable(
            latest.status === 'succeeded'
              ? 'Succeeded payment is missing checkout URL'
              : 'Payment state changed concurrently',
          );
        }
        active = await this.repository.findActiveByOrderId(input.orderId);
      } else {
        const { outcome } = decision;
        if (outcome.kind === 'return')
          return {
            paymentId: saved.id,
            status: saved.status,
            checkoutUrl: outcome.url,
            qr: outcome.qr ?? saved.qr,
          };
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
        active = null;
      }
      depth++;
      now = this.clock();
    }
  }

  private checkPayment(payment: Payment, amount: number) {
    if (payment.amount !== amount) throw new PaymentAmountMismatchException();
    if (payment.provider !== this.gateway.provider)
      throw unavailable('Payment provider unavailable');
  }

  // Collisions consume candidate references, not the concurrent-write recovery budget.
  private async reserve(input: CreatePaymentInput, now: Date) {
    const expiresAt = new Date(input.expiresAt);
    if (!(expiresAt > now)) throw new PaymentOrderExpiredException();
    const { orderId, amount } = input;
    const base = await this.repository.countByOrderId(orderId);
    for (let offset = 0; offset < MAX_CODE_CANDIDATES; offset++) {
      try {
        const { reference } = this.gateway.prepareAttempt({
          orderId,
          amount,
          expiresAt,
          now,
          attempt: base + offset,
        });
        return await this.repository.createOrFindActive({
          orderId,
          amount,
          provider: this.gateway.provider,
          providerOrderCode: reference,
          expiresAt,
          now,
        });
      } catch (error) {
        if (error instanceof ProviderOrderCodeCollisionException) continue;
        if (error instanceof GatewayError) throw this.gatewayFailure(error, orderId);
        throw error;
      }
    }
    throw unavailable('Unable to allocate unique provider order code');
  }

  private async resolveLink(payment: Payment, expired: boolean) {
    const remote = await this.lookup(payment);
    if (remote) return reconcile(payment, remote, 'lookup', expired);
    return missingLink(payment, expired) ?? this.issue(payment);
  }

  private async lookup(payment: Payment) {
    if (payment.providerOrderCode === null) return null;
    try {
      return await this.gateway.findLink(payment.providerOrderCode);
    } catch (error) {
      throw this.gatewayFailure(error, payment.orderId);
    }
  }

  private async issue(payment: Payment): Promise<Decision> {
    const { id, orderId, amount, expiresAt, providerOrderCode: reference } = payment;
    if (reference === null) throw unavailable('Payment record is missing provider order code');
    try {
      const link = await this.gateway.createLink({
        paymentId: id,
        orderId,
        reference,
        amount,
        expiresAt,
        now: this.clock(),
      });
      return reconcile(payment, link, 'create', false);
    } catch (error) {
      if (error instanceof GatewayError && error.kind === 'duplicate') {
        const found = await this.lookup(payment);
        if (found) return reconcile(payment, found, 'lookup', expiresAt <= this.clock());
      }
      throw this.gatewayFailure(error, orderId);
    }
  }

  private async apply(payment: Payment, { write }: Decision) {
    if (!write) return payment;
    const fields = { id: payment.id, status: write.status, updatedAt: this.clock() };
    if (write.kind === 'status') return this.repository.updateStatus(fields);
    return this.repository.attachProviderLink({
      ...fields,
      providerRef: write.link.providerRef,
      checkoutUrl: write.link.checkoutUrl,
      qr: write.link.qr,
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
      return new ConflictException({
        message: 'Existing payment link has expired locally while still pending on provider',
      });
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
