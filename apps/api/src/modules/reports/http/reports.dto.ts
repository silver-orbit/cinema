import { successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import {
  DEFAULT_REPORT_DAYS,
  MAX_REPORT_DAYS,
  type ReportMetrics,
  type ReportOverview,
  type ReportOverviewDay,
} from '../model/reports.model';

const DAY_MS = 86_400_000;

const businessDateSchema = z.iso
  .date()
  .refine((value) => !value.startsWith('0000'), 'Year must be 0001 or later')
  .optional();

/** Shared query schema for overview (#273) and breakdown report endpoints (#274). */
export const reportQuerySchema = z
  .object({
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
  })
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
