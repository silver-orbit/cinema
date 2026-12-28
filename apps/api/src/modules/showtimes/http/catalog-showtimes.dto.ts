import { orderCreationDeadline } from '@/common/booking-time';
import { pageQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { DIMENSIONS, EXPERIENCES } from '@repo/contracts';
import type { CatalogShowtime } from '../services/catalog-showtimes.service';
import {
  businessMinute,
  isOnSale,
  SCREENING_PHASES,
  screeningPhase,
} from '../services/schedule.policy';

const localTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM in Vietnam time')
  .openapi({ type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', example: '18:00' });

export const listCatalogShowtimesQuerySchema = pageQuerySchema
  .extend({
    movieId: z.uuid().toLowerCase().optional(),
    cinemaId: z.uuid().toLowerCase().optional(),
    showDate: z.iso
      .date()
      .refine((date) => !date.startsWith('0000-'), 'Year must be at least 0001')
      .optional()
      .describe(
        'Business date in Vietnam, year 0001 or later. A day runs 05:00 to 05:00, so 00:30 belongs to the day before.',
      ),
    dimension: z.enum(DIMENSIONS).optional(),
    experience: z.enum(EXPERIENCES).optional(),
    timeFrom: localTime
      .optional()
      .describe(
        'Start time from, inclusive. Counted within the business day, so 22:00–02:00 works.',
      ),
    timeTo: localTime
      .optional()
      .describe('Start time before, exclusive. 05:00 means the end of the day.'),
  })
  .refine(
    ({ timeFrom, timeTo }) =>
      timeFrom === undefined ||
      timeTo === undefined ||
      businessMinute(timeFrom) < businessMinute(timeTo, true),
    { message: 'timeFrom must come before timeTo within the business day', path: ['timeTo'] },
  );
export type ListCatalogShowtimesQuery = z.infer<typeof listCatalogShowtimesQuerySchema>;

const timestamp = z.iso.datetime();
const showtimePublicSchema = z
  .object({
    id: z.uuid(),
    showDate: z.iso.date(),
    startAt: timestamp,
    endAt: timestamp,
    salesOpenAt: timestamp.nullable(),
    salesCloseAt: timestamp,
    orderCreationDeadline: timestamp.describe(
      'Exclusive cutoff for new online orders. Existing orders keep their deadlines.',
    ),
    isOnSale: z.boolean().describe('salesOpenAt <= now < salesCloseAt. Holding seats rechecks it.'),
    phase: z.enum(SCREENING_PHASES).describe('scheduled before startAt, started after.'),
    cinema: z.object({ id: z.uuid(), name: z.string(), slug: z.string(), province: z.string() }),
    room: z.object({ id: z.uuid(), name: z.string() }),
    movie: z.object({
      id: z.uuid(),
      title: z.string(),
      slug: z.string(),
      posterUrl: z.string().nullable(),
      ageRating: z.string().nullable(),
      durationMinutes: z.int().nullable(),
    }),
    version: z.object({
      id: z.uuid(),
      dimension: z.enum(DIMENSIONS),
      experience: z.enum(EXPERIENCES),
      audioLanguageCode: z.string(),
      subtitleLanguageCode: z.string().nullable(),
    }),
  })
  .openapi('ShowtimePublic');
type ShowtimePublicDto = z.infer<typeof showtimePublicSchema>;

export const catalogShowtimeResponseSchema = successResponseSchema(
  showtimePublicSchema,
  'ShowtimePublicResponse',
);
export const catalogShowtimePageResponseSchema = paginatedResponseSchema(
  showtimePublicSchema,
  'ShowtimePublicPage',
);

/** Whitelists the fields guests see; `now` is the clock the visibility filter used. */
export function toShowtimePublicDto(s: CatalogShowtime, now: Date): ShowtimePublicDto {
  return {
    id: s.id,
    showDate: s.showDate,
    startAt: s.startAt.toISOString(),
    endAt: s.endAt.toISOString(),
    salesOpenAt: s.salesOpenAt?.toISOString() ?? null,
    salesCloseAt: s.salesCloseAt.toISOString(),
    orderCreationDeadline: orderCreationDeadline(s.salesCloseAt).toISOString(),
    isOnSale: isOnSale(s, now),
    phase: screeningPhase(s, now),
    cinema: s.cinema,
    room: s.room,
    movie: s.movie,
    version: s.version,
  };
}

export type CatalogShowtimeResponse = z.infer<typeof catalogShowtimeResponseSchema>;
export type CatalogShowtimePageResponse = z.infer<typeof catalogShowtimePageResponseSchema>;
