import { pageQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import type { z } from '@/openapi/zod';
import {
  bookingDetailSchema,
  bookingSummarySchema,
  PaginatedResponse,
  SuccessResponse,
  type BookingDetail,
  type BookingSummary,
} from '@repo/contracts';
import type {
  BookingDetailResult,
  BookingPageResult,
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
    cancellation: {
      ...order.cancellation,
      deadline: order.cancellation.deadline?.toISOString() ?? null,
    },
    refunds: order.refunds.map(({ createdAt, completedAt, ...refund }) => ({
      ...refund,
      createdAt: createdAt.toISOString(),
      completedAt: completedAt?.toISOString() ?? null,
    })),
  };
}

/** Shared by /me/orders and the guest lookup; the timestamp is the database time of the read. */
export function bookingPageResponse({
  evaluatedAt,
  ...page
}: BookingPageResult): BookingPageResponse {
  return {
    ...PaginatedResponse.of({ ...page, items: page.items.map(toBookingSummary) }),
    timestamp: evaluatedAt.toISOString(),
  };
}

/** Parsing enforces the ticket rules of the contract before anything leaves the server. */
export function bookingDetailResponse(order: BookingDetailResult): BookingDetailResponse {
  return {
    ...bookingDetailResponseSchema.parse(SuccessResponse.of(toBookingDetail(order))),
    timestamp: order.evaluatedAt.toISOString(),
  };
}
