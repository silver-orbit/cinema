import { pageQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import type { z } from '@/openapi/zod';
import {
  bookingDetailSchema,
  bookingSummarySchema,
  type BookingDetail,
  type BookingSummary,
} from '@repo/contracts';
import type { BookingDetailRow, BookingSummaryRow } from '../services/booking-history.service';
import { toCheckout } from './checkout.dto';

export const bookingHistoryQuerySchema = pageQuerySchema;
export const bookingPageResponseSchema = paginatedResponseSchema(
  bookingSummarySchema,
  'BookingSummaryPage',
);
export const bookingDetailResponseSchema = successResponseSchema(
  bookingDetailSchema,
  'BookingDetailResponse',
);
export type BookingPageResponse = z.infer<typeof bookingPageResponseSchema>;
export type BookingDetailResponse = z.infer<typeof bookingDetailResponseSchema>;

const screeningOf = (order: BookingSummaryRow) => ({
  showtimeId: order.showtimeId,
  cinemaName: order.cinemaName,
  roomName: order.roomName,
  movieTitle: order.movieTitle,
  startAt: order.startAt.toISOString(),
});

/** Whitelist: no contact details, owner hashes, retry keys or QR codes in a list. */
export function toBookingSummary(order: BookingSummaryRow): BookingSummary {
  return {
    orderId: order.id,
    bookingCode: order.bookingCode,
    version: order.version,
    status: order.status,
    totalAmount: order.totalAmount,
    expiresAt: order.expiresAt.toISOString(),
    screening: screeningOf(order),
    createdAt: order.createdAt.toISOString(),
    currency: 'VND',
  };
}

export function toBookingDetail(order: BookingDetailRow): BookingDetail {
  const checkout = toCheckout(order);
  return {
    orderId: checkout.orderId,
    bookingCode: checkout.bookingCode,
    version: checkout.version,
    status: checkout.status,
    totalAmount: checkout.totalAmount,
    expiresAt: checkout.expiresAt,
    screening: checkout.screening,
    createdAt: order.createdAt.toISOString(),
    currency: 'VND',
    items: checkout.items,
    paymentExpiresAt: checkout.paymentExpiresAt,
    paidAt: order.paidAt?.toISOString() ?? null,
    ticketsIssuedAt: order.tickets.ticketsIssuedAt,
    availableActions: order.availableActions,
    tickets: order.tickets.tickets,
  };
}
