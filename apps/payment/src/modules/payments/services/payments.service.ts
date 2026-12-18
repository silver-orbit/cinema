import {
  ConflictException,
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
const MAX_CONCURRENCY_RECOVERY_DEPTH = 3;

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
  findById(id: string): Promise<Payment | null>;
  findActiveByOrderId(orderId: string): Promise<Payment | null>;
  countByOrderId(orderId: string): Promise<number>;
  createOrFindActive(input: NewPayment): Promise<CreateOrFindPaymentResult>;
  attachProviderLink(params: AttachProviderLinkParams): Promise<Payment | null>;
  updateStatus(params: UpdatePaymentStatusParams): Promise<Payment | null>;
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
      return this.resolveExistingPayment(existing, input, now, 0);
    }

    return this.startNewAttempt(input, now, 0);
  }

  private async resolveExistingPayment(
    existing: Payment,
    input: CreatePaymentInput,
    now: Date,
    depth: number,
  ): Promise<CreatePaymentResult> {
    this.assertMatchingAmount(existing, input.amount);

    if (existing.status === 'succeeded') {
      return this.toSucceededResult(existing);
    }

    const isLocallyExpired = existing.expiresAt.getTime() <= now.getTime();
    if (existing.providerRef !== null && existing.checkoutUrl !== null && !isLocallyExpired) {
      return toResult(existing, existing.checkoutUrl);
    }

    const remote = await this.lookupPayosLink(existing);
    if (remote === null) {
      if (existing.providerRef !== null) {
        this.logger.warn(
          {
            paymentId: existing.id,
            orderId: existing.orderId,
            providerOrderCode: existing.providerOrderCode,
            providerRef: existing.providerRef,
          },
          'previously attached payos link not found on reconciliation',
        );
        throw new ServiceUnavailableException({
          message: 'Existing payment link could not be verified on provider',
        });
      }

      if (!isLocallyExpired) {
        return this.issuePayosLink(existing, input, depth);
      }

      const expired = await this.repository.updateStatus({
        id: existing.id,
        status: 'expired',
        updatedAt: new Date(),
      });
      if (!expired) {
        return this.resolveConcurrentUpdate(existing.id, input, depth + 1);
      }

      return this.startNewAttempt(input, new Date(), depth + 1);
    }

    return this.reconcileVerifiedRemoteLink(existing, remote, input, isLocallyExpired, depth);
  }

  private async startNewAttempt(
    input: CreatePaymentInput,
    now: Date,
    depth: number,
  ): Promise<CreatePaymentResult> {
    this.assertRecoveryDepth(depth);
    const expiresAt = parseFutureExpiration(input.expiresAt, now);
    const { payment, created } = await this.reserveActivePayment(
      input.orderId,
      input.amount,
      expiresAt,
      now,
    );

    if (!created) {
      return this.resolveExistingPayment(payment, input, new Date(), depth + 1);
    }

    return this.issuePayosLink(payment, input, depth);
  }

  private async issuePayosLink(
    payment: Payment,
    input: CreatePaymentInput,
    depth: number,
  ): Promise<CreatePaymentResult> {
    const providerOrderCode = payment.providerOrderCode;
    if (providerOrderCode === null) {
      throw new ServiceUnavailableException({
        message: 'Payment record is missing provider order code',
      });
    }

    const expiredAt = Math.floor(payment.expiresAt.getTime() / 1000);
    if (expiredAt <= Math.floor(Date.now() / 1000)) {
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
          const isLocallyExpired = payment.expiresAt.getTime() <= Date.now();
          return this.reconcileVerifiedRemoteLink(
            payment,
            recovered,
            input,
            isLocallyExpired,
            depth,
          );
        }
      }
      throw this.toGatewayAppException(error, payment);
    }

    this.verifyProviderLink(payment, link);

    if (link.state !== 'pending' && link.state !== 'paid') {
      this.logger.warn(
        {
          paymentId: payment.id,
          orderId: payment.orderId,
          providerOrderCode,
          providerState: link.state,
          providerRawStatus: link.rawStatus,
        },
        'payos create link returned unexpected initial state',
      );
      throw new ServiceUnavailableException({
        message: 'Payment provider returned an unexpected payment state',
      });
    }

    const targetStatus: PaymentStatus = link.state === 'paid' ? 'succeeded' : 'pending';
    const updated = await this.repository.attachProviderLink({
      id: payment.id,
      providerRef: link.paymentLinkId,
      checkoutUrl: link.checkoutUrl,
      status: targetStatus,
      updatedAt: new Date(),
    });

    if (!updated) {
      return this.resolveConcurrentUpdate(payment.id, input, depth + 1);
    }

    return toResult(updated, link.checkoutUrl);
  }

  private async reconcileVerifiedRemoteLink(
    payment: Payment,
    remote: PayosPaymentLink,
    input: CreatePaymentInput,
    isLocallyExpired: boolean,
    depth: number,
  ): Promise<CreatePaymentResult> {
    this.verifyProviderLink(payment, remote);
    const updatedAt = new Date();

    switch (remote.state) {
      case 'paid': {
        const updated = await this.repository.attachProviderLink({
          id: payment.id,
          providerRef: remote.paymentLinkId,
          checkoutUrl: remote.checkoutUrl,
          status: 'succeeded',
          updatedAt,
        });
        if (!updated) {
          return this.resolveConcurrentUpdate(payment.id, input, depth + 1);
        }
        return toResult(updated, remote.checkoutUrl);
      }

      case 'expired':
      case 'failed': {
        const finalized =
          payment.providerRef === null
            ? await this.repository.attachProviderLink({
                id: payment.id,
                providerRef: remote.paymentLinkId,
                checkoutUrl: remote.checkoutUrl,
                status: remote.state,
                updatedAt,
              })
            : await this.repository.updateStatus({
                id: payment.id,
                status: remote.state,
                updatedAt,
              });

        if (!finalized) {
          return this.resolveConcurrentUpdate(payment.id, input, depth + 1);
        }

        return this.startNewAttempt(input, new Date(), depth + 1);
      }

      case 'pending': {
        if (!isLocallyExpired) {
          const attached = await this.repository.attachProviderLink({
            id: payment.id,
            providerRef: remote.paymentLinkId,
            checkoutUrl: remote.checkoutUrl,
            status: 'pending',
            updatedAt,
          });
          if (!attached) {
            return this.resolveConcurrentUpdate(payment.id, input, depth + 1);
          }
          return toResult(attached, remote.checkoutUrl);
        }

        // Local expiration passed, but PayOS still holds an active PENDING link:
        // preserve `provider_ref` if missing, keep `pending`, and refuse creating a second link.
        if (payment.providerRef === null) {
          const attached = await this.repository.attachProviderLink({
            id: payment.id,
            providerRef: remote.paymentLinkId,
            checkoutUrl: remote.checkoutUrl,
            status: 'pending',
            updatedAt,
          });
          if (!attached) {
            return this.resolveConcurrentUpdate(payment.id, input, depth + 1);
          }
        }

        this.logger.warn(
          {
            paymentId: payment.id,
            orderId: payment.orderId,
            providerOrderCode: payment.providerOrderCode,
            providerRef: remote.paymentLinkId,
          },
          'local payment expired while payos link remains pending',
        );
        throw new ConflictException({
          message: 'Existing payment link has expired locally while still pending on provider',
        });
      }

      case 'in_progress': {
        if (payment.providerRef === null) {
          const attached = await this.repository.attachProviderLink({
            id: payment.id,
            providerRef: remote.paymentLinkId,
            checkoutUrl: remote.checkoutUrl,
            status: 'pending',
            updatedAt,
          });
          if (!attached) {
            return this.resolveConcurrentUpdate(payment.id, input, depth + 1);
          }
        }

        this.logger.warn(
          {
            paymentId: payment.id,
            orderId: payment.orderId,
            providerOrderCode: payment.providerOrderCode,
            providerRef: remote.paymentLinkId,
            providerRawStatus: remote.rawStatus,
          },
          'payos link is still processing or partially paid',
        );
        throw new ConflictException({
          message: 'Existing payment is currently being processed or partially paid on provider',
        });
      }

      case 'unknown': {
        if (payment.providerRef === null) {
          const attached = await this.repository.attachProviderLink({
            id: payment.id,
            providerRef: remote.paymentLinkId,
            checkoutUrl: remote.checkoutUrl,
            status: 'pending',
            updatedAt,
          });
          if (!attached) {
            return this.resolveConcurrentUpdate(payment.id, input, depth + 1);
          }
        }

        this.logger.warn(
          {
            paymentId: payment.id,
            orderId: payment.orderId,
            providerOrderCode: payment.providerOrderCode,
            providerRef: remote.paymentLinkId,
            providerRawStatus: remote.rawStatus,
          },
          'payos returned unrecognized or incomplete payment state',
        );
        throw new ServiceUnavailableException({
          message: 'Payment provider returned an unrecognized or incomplete payment state',
        });
      }
    }
  }

  private async resolveConcurrentUpdate(
    paymentId: string,
    input: CreatePaymentInput,
    depth: number,
  ): Promise<CreatePaymentResult> {
    this.assertRecoveryDepth(depth);
    const latest = await this.repository.findById(paymentId);
    if (!latest) {
      throw new ServiceUnavailableException({
        message: 'Payment record missing after concurrent update',
      });
    }

    this.assertMatchingAmount(latest, input.amount);

    if (latest.status === 'succeeded') {
      return this.toSucceededResult(latest);
    }

    if (latest.status === 'pending') {
      if (
        latest.providerRef !== null &&
        latest.checkoutUrl !== null &&
        latest.expiresAt.getTime() > Date.now()
      ) {
        return toResult(latest, latest.checkoutUrl);
      }

      this.logger.warn(
        {
          paymentId: latest.id,
          orderId: latest.orderId,
          providerOrderCode: latest.providerOrderCode,
          providerRef: latest.providerRef,
        },
        'concurrent update conflict on pending payment',
      );
      throw new ServiceUnavailableException({
        message: 'Payment state changed concurrently',
      });
    }

    const active = await this.repository.findActiveByOrderId(input.orderId);
    if (active) {
      return this.resolveExistingPayment(active, input, new Date(), depth + 1);
    }

    return this.startNewAttempt(input, new Date(), depth + 1);
  }

  private verifyProviderLink(payment: Payment, link: PayosPaymentLink): void {
    let reason: string | undefined;

    if (payment.providerOrderCode === null || link.orderCode !== payment.providerOrderCode) {
      reason = 'order_code_mismatch';
    } else if (link.amount !== payment.amount) {
      reason = 'amount_mismatch';
    } else if (payment.providerRef !== null && link.paymentLinkId !== payment.providerRef) {
      reason = 'provider_ref_mismatch';
    } else if (link.state === 'paid') {
      if (link.amountPaid !== undefined && link.amountPaid !== payment.amount) {
        reason = 'amount_paid_mismatch';
      } else if (link.amountRemaining !== undefined && link.amountRemaining !== 0) {
        reason = 'amount_remaining_mismatch';
      }
    }

    if (reason) {
      this.logger.error(
        {
          reason,
          paymentId: payment.id,
          orderId: payment.orderId,
          expectedOrderCode: payment.providerOrderCode,
          actualOrderCode: link.orderCode,
          expectedProviderRef: payment.providerRef,
          actualProviderRef: link.paymentLinkId,
          expectedAmount: payment.amount,
          actualAmount: link.amount,
          amountPaid: link.amountPaid,
          amountRemaining: link.amountRemaining,
          providerState: link.state,
          providerRawStatus: link.rawStatus,
        },
        'payos link verification failed',
      );
      throw new ServiceUnavailableException({
        message: 'Reconciled payment link failed verification',
      });
    }
  }

  private assertMatchingAmount(payment: Payment, requestedAmount: number): void {
    if (payment.amount !== requestedAmount) {
      throw new PaymentAmountMismatchException();
    }
  }

  private assertRecoveryDepth(depth: number): void {
    if (depth > MAX_CONCURRENCY_RECOVERY_DEPTH) {
      throw new ServiceUnavailableException({
        message: 'Unable to settle concurrent payment updates',
      });
    }
  }

  private toSucceededResult(payment: Payment): CreatePaymentResult {
    if (!payment.checkoutUrl) {
      throw new ServiceUnavailableException({
        message: 'Succeeded payment is missing checkout URL',
      });
    }
    return toResult(payment, payment.checkoutUrl);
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

  private async lookupPayosLink(payment: Payment): Promise<PayosPaymentLink | null> {
    if (payment.providerOrderCode === null) return null;

    try {
      return await this.gateway.getPaymentLink(payment.providerOrderCode);
    } catch (error) {
      throw this.toGatewayAppException(error, payment);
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
