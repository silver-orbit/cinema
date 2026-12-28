import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import {
  DEFAULT_CONCESSION_REPORT_LIMIT,
  DEFAULT_MOVIE_REPORT_LIMIT,
  DEFAULT_REPORT_DAYS,
  DEFAULT_REPORT_PAGE,
  MAX_CONCESSION_REPORT_LIMIT,
  MAX_MOVIE_REPORT_LIMIT,
  MAX_REPORT_DAYS,
  MOVIE_REPORT_SORTS,
  REPORT_TIME_SLOTS,
  type CinemaReportItem,
  type ConcessionReportItem,
  type MovieReportItem,
  type ReportMetrics,
  type ReportOverview,
  type ReportOverviewDay,
  type TimeSlotReportItem,
} from '../model/reports.model';

const DAY_MS = 86_400_000;

const businessDateSchema = z.iso
  .date()
  .refine((value) => !value.startsWith('0000'), 'Year must be 0001 or later')
  .optional();

const baseReportQuerySchema = z.object({
  from: businessDateSchema.describe('First business date (YYYY-MM-DD), inclusive. Send with to.'),
  to: businessDateSchema.describe(
    `Last business date (YYYY-MM-DD), inclusive, for at most ${MAX_REPORT_DAYS} days. ` +
      `Defaults to the last ${DEFAULT_REPORT_DAYS} business days when omitted.`,
  ),
  cinemaId: z
    .uuid()
    .toLowerCase()
    .optional()
    .describe(
      'Filter by cinema. Managers are restricted to their assigned cinema (404 otherwise).',
    ),
  movieId: z.uuid().toLowerCase().optional().describe('Filter by movie.'),
});

function withReportDateRangeRefinements<
  T extends z.ZodObject<{
    from: typeof businessDateSchema;
    to: typeof businessDateSchema;
  }>,
>(schema: T): T {
  return schema
    .refine(({ from, to }) => (from === undefined) === (to === undefined), {
      message: 'Send from and to together',
      path: ['to'],
    })
    .refine(
      ({ from, to }) => {
        if (!from || !to) return true;
        const days = (Date.parse(to) - Date.parse(from)) / DAY_MS;
        return days >= 0 && days < MAX_REPORT_DAYS;
      },
      {
        message: `to must be on or after from and within ${MAX_REPORT_DAYS} days`,
        path: ['to'],
      },
    );
}

/** Shared by every report endpoint; the only place the date range is checked. */
export const reportQuerySchema = withReportDateRangeRefinements(baseReportQuerySchema);
export type ReportQuery = z.infer<typeof reportQuerySchema>;

export const reportMetricsDtoSchema = z
  .object({
    revenue: z.int().nonnegative(),
    ticketRevenue: z.int().nonnegative(),
    concessionRevenue: z.int().nonnegative(),
    retainedRevenue: z.int().nonnegative(),
    ticketsSold: z.int().nonnegative(),
    seatsSold: z.int().nonnegative(),
    capacity: z.int().nonnegative(),
    occupancyRate: z.number().min(0).max(1).nullable(),
    paidOrders: z.int().nonnegative(),
    cancelledOrders: z
      .int()
      .nonnegative()
      .describe('Orders that were paid and subsequently cancelled.'),
  })
  .openapi('ReportMetricsDto');
export type ReportMetricsDto = z.infer<typeof reportMetricsDtoSchema>;

export const reportOverviewDayDtoSchema = z
  .object({
    date: z.iso.date(),
    revenue: z.int().nonnegative().nullable(),
    ticketsSold: z.int().nonnegative().nullable(),
    capacity: z.int().nonnegative().nullable(),
    occupancyRate: z.number().min(0).max(1).nullable(),
  })
  .openapi('ReportOverviewDayDto');
export type ReportOverviewDayDto = z.infer<typeof reportOverviewDayDtoSchema>;

export const reportOverviewDtoSchema = z
  .object({
    summary: reportMetricsDtoSchema
      .nullable()
      .describe('Null when the selected period has no published screenings or revenue.'),
    previous: z.object({
      from: z.iso.date(),
      to: z.iso.date(),
      summary: reportMetricsDtoSchema.nullable(),
    }),
    byDay: z
      .array(reportOverviewDayDtoSchema)
      .describe('Every business date in range; days without screenings return null metrics.'),
  })
  .openapi('ReportOverviewDto');
export type ReportOverviewDto = z.infer<typeof reportOverviewDtoSchema>;

export const reportOverviewResponseSchema = successResponseSchema(
  reportOverviewDtoSchema,
  'ReportOverviewResponse',
);
export type ReportOverviewResponse = z.infer<typeof reportOverviewResponseSchema>;

export const movieReportQuerySchema = withReportDateRangeRefinements(
  baseReportQuerySchema.extend({
    sort: z
      .enum(MOVIE_REPORT_SORTS)
      .default('revenue')
      .describe('Sort movies descending by metric (ties broken by title, then ID).'),
    page: z.coerce.number().int().min(1).default(DEFAULT_REPORT_PAGE),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(MAX_MOVIE_REPORT_LIMIT)
      .default(DEFAULT_MOVIE_REPORT_LIMIT),
  }),
);
export type MovieReportQuery = z.infer<typeof movieReportQuerySchema>;

export const concessionReportQuerySchema = withReportDateRangeRefinements(
  baseReportQuerySchema.extend({
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(MAX_CONCESSION_REPORT_LIMIT)
      .default(DEFAULT_CONCESSION_REPORT_LIMIT),
  }),
);
export type ConcessionReportQuery = z.infer<typeof concessionReportQuerySchema>;

export const movieReportItemDtoSchema = z
  .object({
    movieId: z.uuid(),
    movieTitle: z.string(),
    posterUrl: z.string().nullable(),
    showtimeCount: z.int().nonnegative(),
    revenue: z.int().nonnegative(),
    ticketsSold: z.int().nonnegative(),
    occupancyRate: z.number().min(0).max(1).nullable(),
  })
  .openapi('MovieReportItemDto');
export type MovieReportItemDto = z.infer<typeof movieReportItemDtoSchema>;

export const movieReportPageResponseSchema = paginatedResponseSchema(
  movieReportItemDtoSchema,
  'MovieReportPageResponse',
);
export type MovieReportPageResponse = z.infer<typeof movieReportPageResponseSchema>;

export const cinemaReportItemDtoSchema = z
  .object({
    cinemaId: z.uuid(),
    cinemaName: z.string(),
    showtimeCount: z.int().nonnegative(),
    revenue: z.int().nonnegative(),
    ticketsSold: z.int().nonnegative(),
    occupancyRate: z.number().min(0).max(1).nullable(),
  })
  .openapi('CinemaReportItemDto');
export type CinemaReportItemDto = z.infer<typeof cinemaReportItemDtoSchema>;

export const cinemaReportResponseSchema = successResponseSchema(
  z.array(cinemaReportItemDtoSchema),
  'CinemaReportResponse',
);
export type CinemaReportResponse = z.infer<typeof cinemaReportResponseSchema>;

export const timeSlotReportItemDtoSchema = z
  .object({
    weekday: z.int().min(1).max(7).describe('ISO weekday: 1 = Monday, 7 = Sunday.'),
    slot: z.enum(REPORT_TIME_SLOTS),
    showtimeCount: z.int().nonnegative(),
    ticketsSold: z.int().nonnegative(),
    occupancyRate: z.number().min(0).max(1).nullable(),
  })
  .openapi('TimeSlotReportItemDto');
export type TimeSlotReportItemDto = z.infer<typeof timeSlotReportItemDtoSchema>;

export const timeSlotReportResponseSchema = successResponseSchema(
  z.array(timeSlotReportItemDtoSchema),
  'TimeSlotReportResponse',
);
export type TimeSlotReportResponse = z.infer<typeof timeSlotReportResponseSchema>;

export const concessionReportItemDtoSchema = z
  .object({
    concessionId: z.uuid(),
    name: z.string(),
    quantity: z.int().nonnegative(),
    revenue: z.int().nonnegative(),
  })
  .openapi('ConcessionReportItemDto');
export type ConcessionReportItemDto = z.infer<typeof concessionReportItemDtoSchema>;

export const concessionReportResponseSchema = successResponseSchema(
  z.array(concessionReportItemDtoSchema),
  'ConcessionReportResponse',
);
export type ConcessionReportResponse = z.infer<typeof concessionReportResponseSchema>;

export function toReportMetricsDto(metrics: ReportMetrics): ReportMetricsDto {
  return {
    revenue: metrics.revenue,
    ticketRevenue: metrics.ticketRevenue,
    concessionRevenue: metrics.concessionRevenue,
    retainedRevenue: metrics.retainedRevenue,
    ticketsSold: metrics.ticketsSold,
    seatsSold: metrics.seatsSold,
    capacity: metrics.capacity,
    occupancyRate: metrics.occupancyRate,
    paidOrders: metrics.paidOrders,
    cancelledOrders: metrics.cancelledOrders,
  };
}

function toReportOverviewDayDto(day: ReportOverviewDay): ReportOverviewDayDto {
  return {
    date: day.date,
    revenue: day.revenue,
    ticketsSold: day.ticketsSold,
    capacity: day.capacity,
    occupancyRate: day.occupancyRate,
  };
}

export function toReportOverviewDto(overview: ReportOverview): ReportOverviewDto {
  return {
    summary: overview.summary ? toReportMetricsDto(overview.summary) : null,
    previous: {
      from: overview.previous.from,
      to: overview.previous.to,
      summary: overview.previous.summary ? toReportMetricsDto(overview.previous.summary) : null,
    },
    byDay: overview.byDay.map(toReportOverviewDayDto),
  };
}

export function toMovieReportItemDto(item: MovieReportItem): MovieReportItemDto {
  return {
    movieId: item.movieId,
    movieTitle: item.movieTitle,
    posterUrl: item.posterUrl,
    showtimeCount: item.showtimeCount,
    revenue: item.revenue,
    ticketsSold: item.ticketsSold,
    occupancyRate: item.occupancyRate,
  };
}

export function toCinemaReportItemDto(item: CinemaReportItem): CinemaReportItemDto {
  return {
    cinemaId: item.cinemaId,
    cinemaName: item.cinemaName,
    showtimeCount: item.showtimeCount,
    revenue: item.revenue,
    ticketsSold: item.ticketsSold,
    occupancyRate: item.occupancyRate,
  };
}

export function toTimeSlotReportItemDto(item: TimeSlotReportItem): TimeSlotReportItemDto {
  return {
    weekday: item.weekday,
    slot: item.slot,
    showtimeCount: item.showtimeCount,
    ticketsSold: item.ticketsSold,
    occupancyRate: item.occupancyRate,
  };
}

export function toConcessionReportItemDto(item: ConcessionReportItem): ConcessionReportItemDto {
  return {
    concessionId: item.concessionId,
    name: item.name,
    quantity: item.quantity,
    revenue: item.revenue,
  };
}
