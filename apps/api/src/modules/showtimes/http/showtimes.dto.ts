import { z } from '@/openapi/zod';
import { successResponseSchema } from '@/common/responses';
import { SHOWTIME_STATUSES, type Showtime } from '../model/showtimes.model';
import {
  isOnSale,
  MAX_PREROLL_MINUTES,
  SCREENING_PHASES,
  screeningPhase,
} from '../services/schedule.policy';

const instant = z.iso
  .datetime({ offset: true })
  .refine(
    (value) => Number.isFinite(Date.parse(value)) && !value.startsWith('0000'),
    'Invalid timestamp',
  );
export const createShowtimeBody = z
  .object({
    roomId: z.uuid().toLowerCase(),
    movieVersionId: z.uuid().toLowerCase(),
    startAt: instant,
    prerollMinutes: z.int().min(0).max(MAX_PREROLL_MINUTES).optional(),
    salesOpenAt: instant.nullable().optional(),
  })
  .openapi('CreateShowtimeRequest');
export const salesWindowBody = z
  .object({ salesOpenAt: instant.nullable() })
  .openapi('UpdateSalesWindowRequest');
export type CreateShowtimeBody = z.infer<typeof createShowtimeBody>;

const timestamp = z.iso.datetime();
export const showtimeAdminSchema = z
  .object({
    id: z.uuid(),
    cinemaId: z.uuid(),
    roomId: z.uuid(),
    layoutId: z.uuid(),
    movieId: z.uuid(),
    movieVersionId: z.uuid(),
    status: z.enum(SHOWTIME_STATUSES),
    phase: z.enum(SCREENING_PHASES),
    showDate: z.iso.date(),
    startAt: timestamp,
    prerollMinutes: z.int(),
    durationMinutes: z.int(),
    endAt: timestamp,
    blockedUntil: timestamp,
    salesOpenAt: timestamp.nullable(),
    salesCloseAt: timestamp,
    isOnSale: z.boolean(),
    publishedAt: timestamp.nullable(),
    cancelledAt: timestamp.nullable(),
    cancelReason: z.string().nullable(),
    cancelNote: z.string().nullable(),
    createdAt: timestamp,
    updatedAt: timestamp,
  })
  .openapi('ShowtimeAdmin');
export const showtimeResponse = successResponseSchema(showtimeAdminSchema, 'ShowtimeAdminResponse');
export type ShowtimeAdminDto = z.infer<typeof showtimeAdminSchema>;
export function toShowtimeAdminDto(s: Showtime, now = new Date()): ShowtimeAdminDto {
  return {
    id: s.id,
    cinemaId: s.cinemaId,
    roomId: s.roomId,
    layoutId: s.layoutId,
    movieId: s.movieId,
    movieVersionId: s.movieVersionId,
    status: s.status,
    phase: screeningPhase(s, now),
    showDate: s.showDate,
    startAt: s.startAt.toISOString(),
    prerollMinutes: s.prerollMinutes,
    durationMinutes: s.durationMinutes,
    endAt: s.endAt.toISOString(),
    blockedUntil: s.blockedUntil.toISOString(),
    salesOpenAt: s.salesOpenAt?.toISOString() ?? null,
    salesCloseAt: s.salesCloseAt.toISOString(),
    isOnSale: isOnSale(s, now),
    publishedAt: s.publishedAt?.toISOString() ?? null,
    cancelledAt: s.cancelledAt?.toISOString() ?? null,
    cancelReason: s.cancelReason,
    cancelNote: s.cancelNote,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}

const amount = z.int().nonnegative();
const seatPrice = z.object({ seatTypeCode: z.string(), amount, maxOccupancy: z.int().positive() });
const prices = z.object({
  showtimeId: z.uuid(),
  currency: z.literal('VND'),
  prices: z.array(seatPrice),
});
export const publicPricesResponse = successResponseSchema(prices, 'PublicShowtimePricesResponse');
export const previewPricesResponse = successResponseSchema(
  prices.extend({
    prices: z.array(
      seatPrice.extend({
        breakdown: z.object({
          base: amount,
          dimensionAmount: amount,
          experienceAmount: amount,
          weekdayAmount: amount,
        }),
      }),
    ),
  }),
  'PreviewShowtimePricesResponse',
);
