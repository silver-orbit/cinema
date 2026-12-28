import { pageQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { DIMENSIONS, EXPERIENCES } from '@repo/contracts';
import { SHOWTIME_STATUSES, type Showtime } from '../model/showtimes.model';
import type { CatalogFilm, CatalogVenue } from '../services/catalog.ports';
import {
  isOnSale,
  MAX_PREROLL_MINUTES,
  SCREENING_PHASES,
  screeningPhase,
} from '../services/schedule.policy';
import type { ScreeningPrice } from '../services/schedule.ports';

export const MAX_BULK_SHOWTIMES = 100;
const instant = z.iso
  .datetime({ offset: true })
  .refine(
    (value) => Number.isFinite(Date.parse(value)) && !value.startsWith('0000'),
    'Invalid timestamp',
  );
export const createShowtimeBodySchema = z
  .object({
    roomId: z.uuid().toLowerCase(),
    movieVersionId: z.uuid().toLowerCase(),
    startAt: instant,
    prerollMinutes: z.int().min(0).max(MAX_PREROLL_MINUTES).optional(),
    salesOpenAt: instant.nullable().optional(),
  })
  .openapi('CreateShowtimeRequest');
export const salesWindowBodySchema = z
  .object({ salesOpenAt: instant.nullable() })
  .openapi('UpdateSalesWindowRequest');
export type CreateShowtimeBody = z.infer<typeof createShowtimeBodySchema>;

/** Linked IDs and times are derived again; status changes go through publish and cancel. */
export const updateShowtimeBodySchema = createShowtimeBodySchema
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Send at least one field',
  })
  .openapi('UpdateShowtimeRequest');
export type UpdateShowtimeBody = z.infer<typeof updateShowtimeBodySchema>;

export const MAX_SCHEDULE_DAYS = 31;
const DAY = 86_400_000;
const businessDate = z.iso
  .date()
  .refine((value) => !value.startsWith('0000'), 'Year must be 0001 or later');

export const listShowtimesQuerySchema = pageQuerySchema
  .extend({
    from: businessDate.describe('First business date, inclusive.'),
    to: businessDate.describe('Last business date, inclusive. At most 31 days after from.'),
    cinemaId: z.uuid().toLowerCase().optional(),
    roomId: z.uuid().toLowerCase().optional(),
    movieId: z.uuid().toLowerCase().optional(),
    status: z.enum(SHOWTIME_STATUSES).optional(),
  })
  .refine(
    ({ from, to }) => {
      const days = (Date.parse(to) - Date.parse(from)) / DAY;
      return days >= 0 && days < MAX_SCHEDULE_DAYS;
    },
    { message: 'to must be on or after from and within 31 days', path: ['to'] },
  );
export type ListShowtimesQuery = z.infer<typeof listShowtimesQuerySchema>;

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
export const showtimeResponseSchema = successResponseSchema(
  showtimeAdminSchema,
  'ShowtimeAdminResponse',
);
export type ShowtimeAdminDto = z.infer<typeof showtimeAdminSchema>;

const showtimeScheduleSchema = showtimeAdminSchema
  .extend({
    cinema: z.object({ id: z.uuid(), name: z.string() }),
    room: z.object({ id: z.uuid(), name: z.string() }),
    movie: z.object({
      id: z.uuid(),
      title: z.string(),
      slug: z.string(),
      posterUrl: z.string().nullable(),
    }),
    version: z.object({
      id: z.uuid(),
      dimension: z.enum(DIMENSIONS),
      experience: z.enum(EXPERIENCES),
      audioLanguageCode: z.string(),
      subtitleLanguageCode: z.string().nullable(),
    }),
    layoutVersion: z.int().describe('Version of the room layout the screening uses.'),
  })
  .openapi('ShowtimeSchedule');
type ShowtimeScheduleDto = z.infer<typeof showtimeScheduleSchema>;
export const showtimeSchedulePageResponseSchema = paginatedResponseSchema(
  showtimeScheduleSchema,
  'ShowtimeSchedulePage',
);
export const showtimeScheduleResponseSchema = successResponseSchema(
  showtimeScheduleSchema,
  'ShowtimeScheduleResponse',
);

export type ScheduledShowtime = {
  show: Showtime;
  venue: CatalogVenue;
  film: CatalogFilm;
  layoutVersion: number;
};

/** Whitelists the names shown next to a screening. */
export function toShowtimeScheduleDto(
  { show, venue, film, layoutVersion }: ScheduledShowtime,
  now: Date,
): ShowtimeScheduleDto {
  return {
    ...toShowtimeAdminDto(show, now),
    cinema: { id: venue.cinema.id, name: venue.cinema.name },
    room: { id: venue.room.id, name: venue.room.name },
    movie: {
      id: film.movie.id,
      title: film.movie.title,
      slug: film.movie.slug,
      posterUrl: film.movie.posterUrl,
    },
    version: {
      id: film.version.id,
      dimension: film.version.dimension,
      experience: film.version.experience,
      audioLanguageCode: film.version.audioLanguageCode,
      subtitleLanguageCode: film.version.subtitleLanguageCode,
    },
    layoutVersion,
  };
}

export function toShowtimeAdminDto(s: Showtime, now: Date): ShowtimeAdminDto {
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
export const publicPricesResponseSchema = successResponseSchema(
  prices,
  'PublicShowtimePricesResponse',
);
export const previewPricesResponseSchema = successResponseSchema(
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

export function toPreviewPricesDto(showtimeId: string, prices: ScreeningPrice[]) {
  return { showtimeId, currency: 'VND' as const, prices };
}

export function toPublicPricesDto(showtimeId: string, rows: ScreeningPrice[]) {
  const prices = rows.map(({ seatTypeCode, amount, maxOccupancy }) => ({
    seatTypeCode,
    amount,
    maxOccupancy,
  }));
  return { showtimeId, currency: 'VND' as const, prices };
}

const noNul = (value: string) => !value.includes('\0');

/** Unknown keys are rejected so a client cannot believe it changed anything else. */
export const cancelShowtimeBodySchema = z
  .strictObject({
    reason: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine(noNul, 'Must not contain a NUL character')
      .describe('Shown to staff and kept with the screening, for example "Projector failure".'),
    note: z
      .string()
      .trim()
      .max(2000)
      .refine(noNul, 'Must not contain a NUL character')
      .nullable()
      .optional()
      .describe('Internal detail. Blank is stored as null.'),
  })
  .openapi('CancelShowtimeRequest');
export type CancelShowtimeBody = z.infer<typeof cancelShowtimeBodySchema>;

export type ShowtimeResponse = z.infer<typeof showtimeResponseSchema>;
export type ShowtimeScheduleResponse = z.infer<typeof showtimeScheduleResponseSchema>;
export type ShowtimeSchedulePageResponse = z.infer<typeof showtimeSchedulePageResponseSchema>;
export type PreviewPricesResponse = z.infer<typeof previewPricesResponseSchema>;
export type PublicPricesResponse = z.infer<typeof publicPricesResponseSchema>;

const ids = z
  .array(z.uuid().toLowerCase())
  .min(1)
  .max(MAX_BULK_SHOWTIMES)
  .superRefine((values, ctx) => {
    const seen = new Set<string>();
    values.forEach((id, i) => {
      if (seen.has(id))
        ctx.addIssue({ code: 'custom', path: [i], message: 'Duplicate screening ID.' });
      seen.add(id);
    });
  })
  .openapi({ uniqueItems: true });
export const bulkCreateShowtimesBodySchema = z
  .strictObject({ items: z.array(createShowtimeBodySchema).min(1).max(MAX_BULK_SHOWTIMES) })
  .openapi('BulkCreateShowtimesRequest');
export const bulkShowtimeIdsBodySchema = z.strictObject({ ids }).openapi('BulkShowtimeIdsRequest');
export const bulkCancelShowtimesBodySchema = z
  .strictObject({ ids, ...cancelShowtimeBodySchema.shape })
  .openapi('BulkCancelShowtimesRequest');
export const bulkShowtimesResponseSchema = successResponseSchema(
  z.object({ ids }).openapi('BulkShowtimesResult'),
  'BulkShowtimesResponse',
);
