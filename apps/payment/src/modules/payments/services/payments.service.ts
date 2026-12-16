import {
  GatewayTimeoutException,
  ServiceUnavailableException,
  type CreatePaymentBody,
  type PaymentStatus,
} from '@repo/backend';
import type { Logger } from 'pino';
import {
  derivePayosOrderCode,
  formatPayosDescription,
  PayosGatewayError,
  type PayosGateway,
  type PayosLinkStatus,
  type PayosPaymentLink,
} from '@/payos';
import type {
  AttachProviderLinkParams,
  CreateOrFindPaymentResult,
  NewPayment,
  Payment,
  UpdatePaymentStatusParams,
} from '../model/payments.model';
import {
  PaymentAmountMismatchException,
  PaymentOrderExpiredException,
  ProviderOrderCodeCollisionException,
} from '../payments.errors';

const INT32_MAX = 2_147_483_647;
const MAX_CODE_COLLISION_RETRIES = 5;

export type PaymentsCheckoutConfig = {
  returnUrl: string;
  cancelUrl: string;
};

export type CreatePaymentInput = CreatePaymentBody;

export type CreatePaymentResult = {
  paymentId: string;
  status: PaymentStatus;
  checkoutUrl: string;
};

export interface PaymentsRepositoryPort {
  findActiveByOrderId(orderId: string): Promise<Payment | null>;
  countByOrderId(orderId: string): Promise<number>;
  createOrFindActive(input: NewPayment): Promise<CreateOrFindPaymentResult>;
  attachProviderLink(params: AttachProviderLinkParams): Promise<Payment>;
  updateStatus(params: UpdatePaymentStatusParams): Promise<Payment>;
}

export class PaymentsService {
  constructor(
    private readonly repository: PaymentsRepositoryPort,
    private readonly gateway: PayosGateway,
    private readonly config: PaymentsCheckoutConfig,
    private readonly logger: Logger,
  ) {}

  async createCheckout(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    const now = new Date();
    const existing = await this.repository.findActiveByOrderId(input.orderId);

    if (existing) {
      this.assertMatchingAmount(existing, input.amount);

      if (existing.status === 'succeeded' && existing.checkoutUrl) {
        return toResult(existing, existing.checkoutUrl);
      }

      if (existing.providerRef && existing.checkoutUrl) {
        if (existing.expiresAt.getTime() > now.getTime()) {
          return toResult(existing, existing.checkoutUrl);
        }

        const settled = await this.reconcileExpiredPending(existing, now);
        if (settled) return settled;
      }
    }

    const expiresAt = parseFutureExpiration(input.expiresAt, now);
    const { payment, created } = await this.reserveActivePayment(
      input.orderId,
      input.amount,
      expiresAt,
      now,
    );

    this.assertMatchingAmount(payment, input.amount);

    if (payment.providerRef && payment.checkoutUrl) {
      return toResult(payment, payment.checkoutUrl);
    }

    // Retry after an earlier timeout/crash where provider_ref was not persisted yet:
    // reconcile against PayOS using the stable providerOrderCode before creating anything new.
    if (!created && payment.providerOrderCode !== null) {
      const reconciled = await this.reconcileInFlightPayment(payment, expiresAt);
      if (reconciled) return reconciled;

      // Previous orderCode had reached a terminal cancelled/expired/failed state on PayOS;
      // reserve a fresh attempt outside the DB transaction before creating a new link.
      const retryNow = new Date();
      const fresh = await this.reserveActivePayment(
        input.orderId,
        input.amount,
        expiresAt,
        retryNow,
      );
      this.assertMatchingAmount(fresh.payment, input.amount);
      if (fresh.payment.providerRef && fresh.payment.checkoutUrl) {
        return toResult(fresh.payment, fresh.payment.checkoutUrl);
      }
      return this.issuePayosLink(fresh.payment);
    }

    return this.issuePayosLink(payment);
  }

  private assertMatchingAmount(payment: Payment, requestedAmount: number): void {
    if (payment.amount !== requestedAmount) {
      throw new PaymentAmountMismatchException();
    }
  }

  private async reserveActivePayment(
    orderId: string,
    amount: number,
    expiresAt: Date,
    now: Date,
  ): Promise<CreateOrFindPaymentResult> {
    const baseAttempt = await this.repository.countByOrderId(orderId);

    for (let offset = 0; offset < MAX_CODE_COLLISION_RETRIES; offset += 1) {
      const providerOrderCode = derivePayosOrderCode(orderId, baseAttempt + offset);
      try {
        return await this.repository.createOrFindActive({
          orderId,
          amount,
          provider: 'payos',
          providerOrderCode,
          expiresAt,
          now,
        });
      } catch (error) {
        if (error instanceof ProviderOrderCodeCollisionException) {
          continue;
        }
        throw error;
      }
    }

    throw new ServiceUnavailableException({
      message: 'Unable to allocate unique provider order code',
    });
  }

  private async reconcileExpiredPending(
    payment: Payment,
    now: Date,
  ): Promise<CreatePaymentResult | null> {
    if (payment.providerOrderCode !== null) {
      const remote = await this.lookupPayosLink(payment);
      if (remote && mapPayosLinkStatus(remote.status) === 'succeeded') {
        const updated = await this.repository.attachProviderLink({
          id: payment.id,
          providerRef: remote.paymentLinkId,
          checkoutUrl: remote.checkoutUrl,
          status: 'succeeded',
          updatedAt: now,
        });
        return toResult(updated, remote.checkoutUrl);
      }
    }

    await this.repository.updateStatus({
      id: payment.id,
      status: 'expired',
      updatedAt: now,
    });
    return null;
  }

  private async reconcileInFlightPayment(
    payment: Payment,
    requestedExpiresAt: Date,
  ): Promise<CreatePaymentResult | null> {
    const remote = await this.lookupPayosLink(payment);
    const now = new Date();

    if (remote) {
      this.assertRemoteAmount(payment, remote);
      const mappedStatus = mapPayosLinkStatus(remote.status);
      const updated = await this.repository.attachProviderLink({
        id: payment.id,
        providerRef: remote.paymentLinkId,
        checkoutUrl: remote.checkoutUrl,
        status: mappedStatus,
        updatedAt: now,
      });

      if (mappedStatus === 'pending' || mappedStatus === 'succeeded') {
        return toResult(updated, remote.checkoutUrl);
      }

      // Remote link exists on PayOS in a terminal failed/expired state; caller may proceed
      // with a new orderCode attempt as long as requestedExpiresAt is still valid.
      parseFutureExpiration(requestedExpiresAt.toISOString(), now);
      return null;
    }

    // PayOS confirmed `orderCode` does not exist (`null`): safe to submit with the same code.
    if (payment.expiresAt.getTime() <= now.getTime()) {
      await this.repository.updateStatus({
        id: payment.id,
        status: 'expired',
        updatedAt: now,
      });
      return null;
    }

    return this.issuePayosLink(payment);
  }

  private async issuePayosLink(payment: Payment): Promise<CreatePaymentResult> {
    const providerOrderCode = payment.providerOrderCode;
    if (providerOrderCode === null) {
      throw new ServiceUnavailableException({
        message: 'Payment record is missing provider order code',
      });
    }

    const expiredAt = Math.floor(payment.expiresAt.getTime() / 1000);
    if (expiredAt <= Math.floor(Date.now() / 1000)) {
      await this.repository.updateStatus({
        id: payment.id,
        status: 'expired',
        updatedAt: new Date(),
      });
      throw new PaymentOrderExpiredException();
    }

    let link: PayosPaymentLink;
    try {
      link = await this.gateway.createPaymentLink({
        orderCode: providerOrderCode,
        amount: payment.amount,
        description: formatPayosDescription(providerOrderCode),
        returnUrl: this.config.returnUrl,
        cancelUrl: this.config.cancelUrl,
        expiredAt,
      });
    } catch (error) {
      if (error instanceof PayosGatewayError && error.kind === 'duplicate') {
        const recovered = await this.lookupPayosLink(payment);
        if (recovered) {
          this.assertRemoteAmount(payment, recovered);
          const mappedStatus = mapPayosLinkStatus(recovered.status);
          if (mappedStatus === 'pending' || mappedStatus === 'succeeded') {
            const attached = await this.repository.attachProviderLink({
              id: payment.id,
              providerRef: recovered.paymentLinkId,
              checkoutUrl: recovered.checkoutUrl,
              status: mappedStatus,
              updatedAt: new Date(),
            });
            return toResult(attached, recovered.checkoutUrl);
          }
        }
      }
      throw this.toGatewayAppException(error, payment);
    }

    const updated = await this.repository.attachProviderLink({
      id: payment.id,
      providerRef: link.paymentLinkId,
      checkoutUrl: link.checkoutUrl,
      status: mapPayosLinkStatus(link.status),
      updatedAt: new Date(),
    });

    return toResult(updated, link.checkoutUrl);
  }

  private async lookupPayosLink(payment: Payment): Promise<PayosPaymentLink | null> {
    if (payment.providerOrderCode === null) return null;

    try {
      return await this.gateway.getPaymentLink(payment.providerOrderCode);
    } catch (error) {
      throw this.toGatewayAppException(error, payment);
    }
  }

  private assertRemoteAmount(payment: Payment, remote: PayosPaymentLink): void {
    if (remote.amount !== payment.amount) {
      this.logger.error(
        {
          paymentId: payment.id,
          orderId: payment.orderId,
          providerOrderCode: payment.providerOrderCode,
        },
        'payos reconciled link amount mismatch',
      );
      throw new ServiceUnavailableException({
        message: 'Reconciled payment link does not match expected amount',
      });
    }
  }

  private toGatewayAppException(error: unknown, payment: Payment): Error {
    if (error instanceof PayosGatewayError) {
      this.logger.warn(
        {
          paymentId: payment.id,
          orderId: payment.orderId,
          providerOrderCode: payment.providerOrderCode,
          kind: error.kind,
          providerCode: error.providerCode,
          httpStatus: error.httpStatus,
        },
        'payos gateway failure',
      );

      if (error.kind === 'timeout') {
        return new GatewayTimeoutException({ message: 'Payment provider timed out' });
      }
      if (error.kind === 'config') {
        return new ServiceUnavailableException({ message: 'Payment provider misconfigured' });
      }
      return new ServiceUnavailableException({ message: 'Payment provider unavailable' });
    }

    this.logger.error(
      {
        paymentId: payment.id,
        orderId: payment.orderId,
      },
      'unexpected payment provider failure',
    );
    return new ServiceUnavailableException({ message: 'Payment provider unavailable' });
  }
}

export function mapPayosLinkStatus(status: PayosLinkStatus): PaymentStatus {
  switch (status) {
    case 'PAID':
      return 'succeeded';
    case 'EXPIRED':
      return 'expired';
    case 'CANCELLED':
    case 'FAILED':
      return 'failed';
    case 'PENDING':
    case 'PROCESSING':
    case 'UNDERPAID':
      return 'pending';
  }
}

function parseFutureExpiration(iso: string, now: Date): Date {
  const parsed = new Date(iso);
  const unixSeconds = Math.floor(parsed.getTime() / 1000);
  const nowSeconds = Math.floor(now.getTime() / 1000);

  if (!Number.isFinite(unixSeconds) || unixSeconds <= nowSeconds || unixSeconds > INT32_MAX) {
    throw new PaymentOrderExpiredException();
  }

  return parsed;
}

function toResult(payment: Payment, checkoutUrl: string): CreatePaymentResult {
  return {
    paymentId: payment.id,
    status: payment.status,
    checkoutUrl,
  };
}
