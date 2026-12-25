import { z } from 'zod';
import { cancellationSchema, refundViewSchema } from './refunds';
import {
  checkoutSchema,
  orderReceiptSchema,
  orderSelectionSchema,
  MAX_ORDER_SEATS,
} from './orders';

export const TICKET_STATUSES = ['issued', 'checked_in', 'cancelled'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const MAX_TICKETS_PER_ORDER = MAX_ORDER_SEATS;
export const ticketCodeSchema = z.string().regex(/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{16}$/);

export const ticketSchema = z
  .strictObject({
    ticketId: z.uuid(),
    seatLabel: z.string().min(1),
    seatTypeCode: z.string().min(1),
    maxOccupancy: z.int().min(1).max(4),
    status: z.enum(TICKET_STATUSES),
    ticketCode: ticketCodeSchema.nullable(),
    qrPayload: ticketCodeSchema.nullable(),
    issuedAt: z.iso.datetime(),
  })
  .refine((t) => t.ticketCode === t.qrPayload && (t.status === 'issued' || t.ticketCode === null), {
    path: ['qrPayload'],
  });
export type Ticket = z.infer<typeof ticketSchema>;

export const bookingLookupSchema = z.strictObject({
  email: orderSelectionSchema.shape.contact.shape.email,
  bookingCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$/)
    .optional(),
});
export const verifyBookingLookupSchema = z.strictObject({
  email: bookingLookupSchema.shape.email,
  code: z.string().regex(/^\d{6}$/),
});
export type BookingLookup = z.infer<typeof bookingLookupSchema>;
export type VerifyBookingLookup = z.infer<typeof verifyBookingLookupSchema>;

export const TICKET_ACTIONS = ['view_tickets', 'resend_tickets'] as const;
export type TicketAction = (typeof TICKET_ACTIONS)[number];
export const ticketAccessSchema = z.object({
  ticketsIssuedAt: z.iso.datetime().nullable(),
  availableActions: z.array(z.enum(TICKET_ACTIONS)),
});
export const bookingSummarySchema = orderReceiptSchema.extend({
  screening: checkoutSchema.shape.screening,
  createdAt: z.iso.datetime(),
  currency: z.literal('VND'),
});
const tickets = z
  .array(ticketSchema)
  .max(MAX_TICKETS_PER_ORDER)
  .refine((rows) => new Set(rows.map((t) => t.seatLabel)).size === rows.length)
  .refine((rows) => new Set(rows.map((t) => t.ticketId)).size === rows.length)
  .refine((rows) => {
    const codes = rows.flatMap((t) => (t.ticketCode === null ? [] : [t.ticketCode]));
    return new Set(codes).size === codes.length;
  });

function matchesIssuance(value: { ticketsIssuedAt: string | null; tickets: Ticket[] }) {
  return value.ticketsIssuedAt === null ? value.tickets.length === 0 : value.tickets.length > 0;
}

export const orderTicketsSchema = z
  .strictObject({
    screening: checkoutSchema.shape.screening,
    ticketsIssuedAt: ticketAccessSchema.shape.ticketsIssuedAt,
    tickets,
  })
  .refine(matchesIssuance, { path: ['ticketsIssuedAt'] });
export const bookingDetailSchema = bookingSummarySchema
  .extend({
    ...ticketAccessSchema.shape,
    items: checkoutSchema.shape.items,
    paymentExpiresAt: checkoutSchema.shape.paymentExpiresAt,
    paidAt: z.iso.datetime().nullable(),
    tickets,
    cancellation: cancellationSchema,
    refunds: z.array(refundViewSchema),
  })
  .refine(matchesIssuance, { path: ['ticketsIssuedAt'] })
  .refine(
    (detail) => {
      if (!detail.ticketsIssuedAt) return true;
      const seats = detail.items.filter((item) => item.kind === 'seat');
      return (
        seats.length === detail.tickets.length &&
        detail.tickets.every((ticket) =>
          seats.some(
            (seat) =>
              seat.label === ticket.seatLabel &&
              seat.seatTypeCode === ticket.seatTypeCode &&
              seat.maxOccupancy === ticket.maxOccupancy,
          ),
        )
      );
    },
    { path: ['tickets'] },
  )
  .refine(
    (detail) => {
      if (detail.status === 'paid' && detail.paidAt && detail.ticketsIssuedAt) return true;
      return (
        detail.availableActions.length === 0 &&
        detail.tickets.every((ticket) => ticket.ticketCode === null)
      );
    },
    { path: ['tickets'] },
  );
export const resendTicketsHeadersSchema = z.object({
  'idempotency-key': z
    .uuid()
    .toLowerCase()
    .describe('A new UUID for each resend; reuse it only to retry the same resend.'),
});
export const ticketEmailReceiptSchema = z.strictObject({ requestId: z.uuid() });
export type BookingSummary = z.infer<typeof bookingSummarySchema>;
export type BookingDetail = z.infer<typeof bookingDetailSchema>;
export type OrderTickets = z.infer<typeof orderTicketsSchema>;
