import { paymentQrSchema } from '@repo/contracts';
import { z } from 'zod';
import { AppException, type AppExceptionOptions } from './errors';

export const PAYMENT_STATUSES = ['pending', 'succeeded', 'failed', 'expired'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const MAX_PAYMENT_AMOUNT_VND = 2_000_000_000;

export const PAYMENT_ERROR_CODE = {
  AMOUNT_MISMATCH: 'PAYMENT.AMOUNT_MISMATCH',
  ORDER_EXPIRED: 'PAYMENT.ORDER_EXPIRED',
  RECONCILIATION_NOT_FOUND: 'RECONCILIATION.NOT_FOUND',
  RECONCILIATION_ALREADY_CLOSED: 'RECONCILIATION.ALREADY_CLOSED',
} as const;
export type PaymentErrorCode = (typeof PAYMENT_ERROR_CODE)[keyof typeof PAYMENT_ERROR_CODE];

/** Shared so Core can pass these answers of Payment on with the same status. */
export const RECONCILIATION_ERROR_HTTP_STATUS = {
  [PAYMENT_ERROR_CODE.RECONCILIATION_NOT_FOUND]: 404,
  [PAYMENT_ERROR_CODE.RECONCILIATION_ALREADY_CLOSED]: 409,
} as const;

export class ReconciliationNotFoundException extends AppException {
  readonly code = PAYMENT_ERROR_CODE.RECONCILIATION_NOT_FOUND;

  constructor({ message = 'Reconciliation case not found', ...options }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

export class ReconciliationAlreadyClosedException extends AppException {
  readonly code = PAYMENT_ERROR_CODE.RECONCILIATION_ALREADY_CLOSED;

  constructor({
    message = 'Reconciliation case is already closed',
    ...options
  }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

/** Request body contract of `POST /api/v1/internal/payments` between `api` and `payment`. */
export const createPaymentBodySchema = z
  .object({
    orderId: z.uuid(),
    amount: z.int().positive().max(MAX_PAYMENT_AMOUNT_VND),
    expiresAt: z.iso
      .datetime({ offset: true })
      .describe('Exclusive deadline for issuing or reopening checkout'),
    providerExpiresAt: z.iso
      .datetime({ offset: true })
      .optional()
      .describe('Payment acceptance deadline, defaults to expiresAt'),
  })
  .refine(
    ({ expiresAt, providerExpiresAt }) => {
      if (!providerExpiresAt) return true;
      const graceMs = Date.parse(providerExpiresAt) - Date.parse(expiresAt);
      return graceMs >= 0 && graceMs <= 60_000;
    },
    {
      path: ['providerExpiresAt'],
      message: 'Provider deadline must be within 60 seconds after checkout closes',
    },
  );
export type CreatePaymentBody = z.infer<typeof createPaymentBodySchema>;

/** Response `data` contract of `POST /api/v1/internal/payments` (`200 OK`). */
export const createPaymentDtoSchema = z.object({
  paymentId: z.uuid(),
  status: z.enum(PAYMENT_STATUSES),
  checkoutExpiresAt: z.iso.datetime().optional(),
  checkoutUrl: z.url({ protocol: /^https?$/ }),
  // nullish so an older payment deploy without qr still parses.
  qr: paymentQrSchema.nullish(),
});
export type CreatePaymentDto = z.infer<typeof createPaymentDtoSchema>;

/** `unknown`: the provider did not answer or money may have arrived, so the order must stay. */
export const PAYMENT_CANCEL_OUTCOMES = ['cancelled', 'paid', 'unknown'] as const;
export type PaymentCancelOutcome = (typeof PAYMENT_CANCEL_OUTCOMES)[number];

/** Contract of `POST /api/v1/internal/payments/cancel` (scope `payments:cancel`). */
export const cancelPaymentBodySchema = z.strictObject({ orderId: z.uuid() });
export type CancelPaymentBody = z.infer<typeof cancelPaymentBodySchema>;
export const cancelPaymentDtoSchema = z.strictObject({ outcome: z.enum(PAYMENT_CANCEL_OUTCOMES) });
export type CancelPaymentDto = z.infer<typeof cancelPaymentDtoSchema>;
