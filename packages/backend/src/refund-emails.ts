import { z } from 'zod';
import { bookingTicketEmailSchema } from './booking-emails';
import { LATE_PAYMENT_REASONS } from './payment-events';
import { MAX_PAYMENT_AMOUNT_VND } from './payments';

export const REFUND_EMAIL_TEMPLATES = [
  'refund-requested',
  'refund-completed',
  'refund-account-needed',
] as const;
export type RefundEmailTemplate = (typeof REFUND_EMAIL_TEMPLATES)[number];

const bookingCodeSchema = bookingTicketEmailSchema.shape.bookingCode;
const screeningSchema = bookingTicketEmailSchema.shape.screening;
const refundAmountSchema = z.int().positive().max(MAX_PAYMENT_AMOUNT_VND);
const refundPercentSchema = z.int().min(1).max(100);
const maskedAccountNumberSchema = z.string().regex(/^\*{6}[A-Z0-9]{4}$/);
const transactionRefSchema = z.string().trim().min(1).max(100);
const refundReasonSchema = z.string().trim().min(1).max(300).nullable();

export const refundRequestedEmailSchema = z.strictObject({
  bookingCode: bookingCodeSchema,
  screening: screeningSchema,
  amount: refundAmountSchema,
  percent: refundPercentSchema,
  accountNumberMasked: maskedAccountNumberSchema,
});
export type RefundRequestedEmail = z.infer<typeof refundRequestedEmailSchema>;

export const refundCompletedEmailSchema = z.strictObject({
  bookingCode: bookingCodeSchema,
  amount: refundAmountSchema,
  transactionRef: transactionRefSchema,
  accountNumberMasked: maskedAccountNumberSchema,
});
export type RefundCompletedEmail = z.infer<typeof refundCompletedEmailSchema>;

export const refundAccountNeededEmailSchema = z.strictObject({
  bookingCode: bookingCodeSchema,
  amount: refundAmountSchema,
  reason: refundReasonSchema,
  latePaymentReason: z.enum(LATE_PAYMENT_REASONS).nullable(),
});
export type RefundAccountNeededEmail = z.infer<typeof refundAccountNeededEmailSchema>;
