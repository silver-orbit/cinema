import { pageQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import {
  bankAccountSchema,
  maskAccountNumber,
  ORDER_STATUSES,
  REFUND_METHODS,
  REFUND_SOURCES,
  REFUND_STATUSES,
  type RefundStatus,
} from '@repo/contracts';
import type { StaffRefund, StaffRefundRow } from '../services/staff-refunds.service';

/** One line of text that a bank app, a mail or a log can show safely. */
const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^\P{Cc}*$/u, 'Must not contain control characters');

export const listAdminRefundsQuerySchema = pageQuerySchema.extend({
  status: z
    .preprocess(
      (value) => (typeof value === 'string' ? [value] : value),
      z.array(z.enum(REFUND_STATUSES)).min(1).default(['requested']),
    )
    .openapi({
      type: 'array',
      items: { type: 'string', enum: [...REFUND_STATUSES] },
      default: ['requested'],
      description: 'Repeat to match any of several.',
    }) as unknown as z.ZodType<RefundStatus[]>,
  source: z.enum(REFUND_SOURCES).optional(),
  cinemaId: z.uuid().toLowerCase().optional().describe('For admins; staff have one cinema.'),
  q: line(100).toUpperCase().optional().describe('Full booking code, any letter case.'),
});
export type ListAdminRefundsQuery = z.infer<typeof listAdminRefundsQuerySchema>;

export const completeRefundBodySchema = z
  .strictObject({
    sentTo: z
      .strictObject({
        bankBin: bankAccountSchema.shape.bankBin,
        accountNumberLast4: z
          .string()
          .regex(/^[A-Za-z0-9]{4}$/)
          .toUpperCase(),
      })
      .describe('The account the money went to, as shown when staff opened the refund.'),
    transactionRef: line(100).describe('Reference the bank app shows after the transfer.'),
    note: z
      .string()
      .trim()
      .max(500)
      .refine((value) => !value.includes('\0'), 'Must not contain a NUL character')
      .optional()
      .describe('For staff only; the customer never sees it.'),
  })
  .openapi('CompleteRefundRequest');
export type CompleteRefundBody = z.infer<typeof completeRefundBodySchema>;

export const failRefundBodySchema = z
  .strictObject({ reason: line(300).describe('The customer reads this.') })
  .openapi('FailRefundRequest');
export type FailRefundBody = z.infer<typeof failRefundBodySchema>;

export const enterRefundAccountBodySchema = bankAccountSchema.extend({
  transferNote: line(100).describe(
    'Transfer note on the customer’s bank receipt: DH and 7 digits.',
  ),
});
export type EnterRefundAccountBody = z.infer<typeof enterRefundAccountBodySchema>;

const timestamp = z.iso.datetime();
export const adminRefundRowDtoSchema = z
  .object({
    refundId: z.uuid(),
    orderId: z.uuid(),
    bookingCode: z.string(),
    cinemaName: z.string(),
    source: z.enum(REFUND_SOURCES),
    status: z.enum(REFUND_STATUSES),
    amount: z.int(),
    bankBin: z.string().nullable(),
    accountNumberMasked: z.string().nullable(),
    createdAt: timestamp,
  })
  .openapi('AdminRefundRowDto');
export type AdminRefundRowDto = z.infer<typeof adminRefundRowDtoSchema>;
export const adminRefundPageResponseSchema = paginatedResponseSchema(
  adminRefundRowDtoSchema,
  'AdminRefundPage',
);

export const adminRefundDtoSchema = z
  .object({
    refundId: z.uuid(),
    source: z.enum(REFUND_SOURCES),
    status: z.enum(REFUND_STATUSES),
    method: z.enum(REFUND_METHODS),
    amount: z.int(),
    percent: z.int(),
    account: z
      .object({ bankBin: z.string(), accountNumber: z.string(), accountName: z.string() })
      .nullable()
      .describe('The full account to transfer to; null until the customer enters one.'),
    accountIssue: z.string().nullable(),
    transactionRef: z.string().nullable(),
    note: z.string().nullable(),
    processedBy: z.string().nullable().describe('Full name of the staff member who sent it.'),
    createdAt: timestamp,
    completedAt: timestamp.nullable(),
    order: z.object({
      orderId: z.uuid(),
      bookingCode: z.string(),
      status: z.enum(ORDER_STATUSES),
      totalAmount: z.int(),
      movieTitle: z.string(),
      cinemaName: z.string(),
      startAt: timestamp,
    }),
  })
  .openapi('AdminRefundDto');
export type AdminRefundDto = z.infer<typeof adminRefundDtoSchema>;
export const adminRefundResponseSchema = successResponseSchema(
  adminRefundDtoSchema,
  'AdminRefundResponse',
);

export function toAdminRefundRowDto({ refund, order }: StaffRefundRow): AdminRefundRowDto {
  return {
    refundId: refund.id,
    orderId: refund.orderId,
    bookingCode: order.bookingCode,
    cinemaName: order.cinemaName,
    source: refund.source,
    status: refund.status,
    amount: refund.amount,
    bankBin: refund.account?.bankBin ?? null,
    accountNumberMasked: refund.account && maskAccountNumber(refund.account.accountNumber),
    createdAt: refund.createdAt.toISOString(),
  };
}

/** The only response with a full account number, for staff who are about to send the money. */
export function toAdminRefundDto({ refund, order, processedBy }: StaffRefund): AdminRefundDto {
  return {
    refundId: refund.id,
    source: refund.source,
    status: refund.status,
    method: refund.method,
    amount: refund.amount,
    percent: refund.percent,
    account: refund.account,
    accountIssue: refund.accountIssue,
    transactionRef: refund.transactionRef,
    note: refund.note,
    processedBy,
    createdAt: refund.createdAt.toISOString(),
    completedAt: refund.completedAt?.toISOString() ?? null,
    order: { ...order, startAt: order.startAt.toISOString() },
  };
}
