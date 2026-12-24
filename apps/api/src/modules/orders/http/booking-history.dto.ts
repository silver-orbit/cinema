import { pageQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import type { z } from '@/openapi/zod';
import {
  bookingDetailSchema,
  bookingSummarySchema,
  type BookingDetail,
  type BookingSummary,
} from '@repo/contracts';
import type {
  BookingDetailResult,
  BookingSummaryResult,
} from '../services/booking-history.service';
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

const screeningOf = (order: BookingSummaryResult) => ({
  showtimeId: order.showtimeId,
  cinemaName: order.cinemaName,
  roomName: order.roomName,
  movieTitle: order.movieTitle,
  startAt: order.startAt.toISOString(),
});

/** Whitelist: no contact details, owner hashes, retry keys or QR codes in a list. */
export function toBookingSummary(order: BookingSummaryResult): BookingSummary {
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

export function toBookingDetail(order: BookingDetailResult): BookingDetail {
  return {
    ...toCheckout(order),
    createdAt: order.createdAt.toISOString(),
    paidAt: order.paidAt?.toISOString() ?? null,
    ticketsIssuedAt: order.tickets.ticketsIssuedAt,
    availableActions: order.availableActions,
    tickets: order.tickets.tickets,
  };
}
