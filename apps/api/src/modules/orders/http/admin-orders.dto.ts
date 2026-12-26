import { pageQuerySchema, sortQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { paymentAttemptSchema } from '@repo/backend';
import {
  checkoutSchema,
  ORDER_STATUSES,
  REFUND_SOURCES,
  REFUND_STATUSES,
  TICKET_STATUSES,
} from '@repo/contracts';
import { ORDER_SORT_FIELDS } from '../model/orders.model';
import { TIMELINE_EVENTS } from '../services/admin-orders.policy';
import type { AdminOrder, AdminOrderRow } from '../services/admin-orders.service';
import { toBillItems } from './checkout.dto';

export const MAX_ORDER_LIST_DAYS = 31;
export const DEFAULT_ORDER_LIST_DAYS = 7;
const DAY = 86_400_000;
const bookingDate = z.iso
  .date()
  .refine((value) => !value.startsWith('0000'), 'Year must be 0001 or later')
  .optional();

export const listAdminOrdersQuerySchema = pageQuerySchema
  .extend({
    from: bookingDate.describe('First booking date in Vietnam, inclusive. Send with to.'),
    to: bookingDate.describe(
      `Last booking date, inclusive, for at most ${MAX_ORDER_LIST_DAYS} days. Without from and to: the last ${DEFAULT_ORDER_LIST_DAYS} days including today.`,
    ),
    cinemaId: z.uuid().toLowerCase().optional().describe('For admins; a manager has one cinema.'),
    status: z.enum(ORDER_STATUSES).optional(),
    q: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .refine((value) => !value.includes('\0'), 'Must not contain a NUL character')
      .optional()
      .describe('Part of the booking code or customer name; letter case and accents are ignored.'),
    sort: sortQuerySchema(ORDER_SORT_FIELDS, ['createdAt:desc']),
  })
  .refine(({ from, to }) => (from === undefined) === (to === undefined), {
    message: 'Send from and to together',
    path: ['to'],
  })
  .refine(
    ({ from, to }) => {
      if (!from || !to) return true;
      const days = (Date.parse(to) - Date.parse(from)) / DAY;
      return days >= 0 && days < MAX_ORDER_LIST_DAYS;
    },
    {
      message: `to must be on or after from and within ${MAX_ORDER_LIST_DAYS} days`,
      path: ['to'],
    },
  );
export type ListAdminOrdersQuery = z.infer<typeof listAdminOrdersQuerySchema>;

/** Seven days up to today when the client sends no dates. */
export function bookingDates(
  { from, to }: Pick<ListAdminOrdersQuery, 'from' | 'to'>,
  today: string,
) {
  if (from && to) return { from, to };
  const first = new Date(Date.parse(today) - (DEFAULT_ORDER_LIST_DAYS - 1) * DAY);
  return { from: first.toISOString().slice(0, 10), to: today };
}

const timestamp = z.iso.datetime();
export const adminOrderRowDtoSchema = z
  .object({
    orderId: z.uuid(),
    bookingCode: z.string(),
    status: z.enum(ORDER_STATUSES).describe('An order past its deadline is already expired.'),
    customerName: z.string(),
    customerEmailMasked: z.string().describe('First character and domain, e.g. n***@gmail.com.'),
    isGuest: z.boolean(),
    cinemaId: z.uuid(),
    cinemaName: z.string(),
    movieTitle: z.string(),
    startAt: timestamp,
    seatCount: z.int(),
    concessionCount: z.int().describe('Concession lines, not units.'),
    totalAmount: z.int(),
    createdAt: timestamp,
    paidAt: timestamp.nullable(),
  })
  .openapi('AdminOrderRowDto');
export type AdminOrderRowDto = z.infer<typeof adminOrderRowDtoSchema>;
export const adminOrderPageResponseSchema = paginatedResponseSchema(
  adminOrderRowDtoSchema,
  'AdminOrderPage',
);

const staffName = z.string().nullable();
export const adminOrderDtoSchema = adminOrderRowDtoSchema
  .extend({
    roomName: z.string(),
    items: checkoutSchema.shape.items,
    tickets: z.array(
      z.object({
        ticketId: z.uuid(),
        ticketCodeSuffix: z.string().length(4).describe('Last 4 characters; never the full code.'),
        seatLabel: z.string(),
        status: z.enum(TICKET_STATUSES),
        checkedInAt: timestamp.nullable(),
        checkedInBy: staffName,
      }),
    ),
    concessionsCollectedAt: timestamp.nullable(),
    concessionsCollectedBy: staffName,
    cancelledAt: timestamp.nullable(),
    refunds: z.array(
      z.object({
        refundId: z.uuid(),
        source: z.enum(REFUND_SOURCES),
        status: z.enum(REFUND_STATUSES),
        amount: z.int(),
      }),
    ),
    timeline: z
      .array(
        z.object({
          type: z.enum(TIMELINE_EVENTS),
          at: timestamp,
          by: staffName.describe('Staff name; null for the customer or the system.'),
        }),
      )
      .describe('Oldest first, with one ticket_checked_in for each used ticket.'),
  })
  .openapi('AdminOrderDto');
export type AdminOrderDto = z.infer<typeof adminOrderDtoSchema>;
export const adminOrderResponseSchema = successResponseSchema(
  adminOrderDtoSchema,
  'AdminOrderResponse',
);

export const adminPaymentAttemptDtoSchema = z
  .object(paymentAttemptSchema.shape)
  .openapi('AdminPaymentAttemptDto');
export const adminOrderPaymentsResponseSchema = successResponseSchema(
  z.array(adminPaymentAttemptDtoSchema),
  'AdminOrderPaymentsResponse',
);

function maskEmail(email: string) {
  return `${email.slice(0, 1)}***${email.slice(email.lastIndexOf('@'))}`;
}

/** Whitelist: no full email, owner hashes or retry keys. */
export function toAdminOrderRowDto(order: AdminOrderRow): AdminOrderRowDto {
  return {
    orderId: order.id,
    bookingCode: order.bookingCode,
    status: order.status,
    customerName: order.contactName,
    customerEmailMasked: maskEmail(order.contactEmail),
    isGuest: order.userId === null,
    cinemaId: order.cinemaId,
    cinemaName: order.cinemaName,
    movieTitle: order.movieTitle,
    startAt: order.startAt.toISOString(),
    seatCount: order.seatCount,
    concessionCount: order.concessionCount,
    totalAmount: order.totalAmount,
    createdAt: order.createdAt.toISOString(),
    paidAt: order.paidAt?.toISOString() ?? null,
  };
}

export function toAdminOrderDto(found: AdminOrder): AdminOrderDto {
  const { order } = found;
  return {
    ...toAdminOrderRowDto(order),
    roomName: order.roomName,
    items: toBillItems(order),
    tickets: found.tickets.map(({ ticketCode, checkedInAt, ...ticket }) => ({
      ...ticket,
      ticketCodeSuffix: ticketCode.slice(-4),
      checkedInAt: checkedInAt?.toISOString() ?? null,
    })),
    concessionsCollectedAt: order.concessionsCollectedAt?.toISOString() ?? null,
    concessionsCollectedBy: found.concessionsCollectedBy,
    cancelledAt: order.cancelledAt?.toISOString() ?? null,
    refunds: found.refunds.map(({ refundId, source, status, amount }) => ({
      refundId,
      source,
      status,
      amount,
    })),
    timeline: found.timeline.map(({ type, at, by }) => ({ type, at: at.toISOString(), by })),
  };
}
