import { todayInVietnam } from '@/common/calendar';
import { ValidationException } from '@repo/backend';
import {
  BUSINESS_DAY_OFFSET_HOURS,
  DEFAULT_REPORT_DAYS,
  MAX_REPORT_DAYS,
  OCCUPANCY_RATE_SCALE,
  type DailyReportRow,
  type ReportDateRange,
  type ReportMetrics,
  type ReportOverviewDay,
} from '../model/reports.model';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function formatUtcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function parseBusinessDateMs(value: string, field: 'from' | 'to'): number {
  if (!ISO_DATE_PATTERN.test(value) || value.startsWith('0000')) {
    throw new ValidationException({
      details: [{ field, message: 'Invalid ISO date (YYYY-MM-DD)' }],
    });
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || formatUtcDate(ms) !== value) {
    throw new ValidationException({
      details: [{ field, message: 'Invalid ISO date (YYYY-MM-DD)' }],
    });
  }
  return ms;
}

/**
 * Current business date (`YYYY-MM-DD`) in Vietnam, where each business day starts at 05:00
 * (so 00:30 Sunday still belongs to Saturday, matching `showtimes.show_date`).
 */
export function currentBusinessDate(now: Date): string {
  return todayInVietnam(new Date(now.getTime() - BUSINESS_DAY_OFFSET_HOURS * HOUR_MS));
}

export function validateReportDateRange(from?: string, to?: string): ReportDateRange | undefined {
  if (from === undefined && to === undefined) return undefined;
  if (from === undefined || to === undefined) {
    throw new ValidationException({
      details: [{ field: 'to', message: 'Send from and to together' }],
    });
  }
  const fromMs = parseBusinessDateMs(from, 'from');
  const toMs = parseBusinessDateMs(to, 'to');
  const spanDays = Math.round((toMs - fromMs) / DAY_MS) + 1;
  if (spanDays < 1 || spanDays > MAX_REPORT_DAYS) {
    throw new ValidationException({
      details: [
        {
          field: 'to',
          message: `to must be on or after from and within ${MAX_REPORT_DAYS} days`,
        },
      ],
    });
  }
  return { from, to };
}

export function defaultReportDateRange(todayBusinessDate: string): ReportDateRange {
  const todayMs = parseBusinessDateMs(todayBusinessDate, 'to');
  return {
    from: formatUtcDate(todayMs - (DEFAULT_REPORT_DAYS - 1) * DAY_MS),
    to: todayBusinessDate,
  };
}

export function resolveReportDateRange(
  input: { from?: string; to?: string },
  todayBusinessDate: string,
): ReportDateRange {
  return validateReportDateRange(input.from, input.to) ?? defaultReportDateRange(todayBusinessDate);
}

/** Preceding contiguous period with the exact same inclusive day count. */
export function previousDateRange({ from, to }: ReportDateRange): ReportDateRange {
  const fromMs = parseBusinessDateMs(from, 'from');
  const toMs = parseBusinessDateMs(to, 'to');
  const spanDays = Math.round((toMs - fromMs) / DAY_MS) + 1;
  return {
    from: formatUtcDate(fromMs - spanDays * DAY_MS),
    to: formatUtcDate(fromMs - DAY_MS),
  };
}

export function listBusinessDates({ from, to }: ReportDateRange): string[] {
  const fromMs = parseBusinessDateMs(from, 'from');
  const toMs = parseBusinessDateMs(to, 'to');
  const spanDays = Math.round((toMs - fromMs) / DAY_MS) + 1;
  return Array.from({ length: spanDays }, (_, index) => formatUtcDate(fromMs + index * DAY_MS));
}

/**
 * `seatsSold / capacity` rounded to 4 decimal places and clamped to `[0, 1]`.
 * Null when `capacity` is 0; clamped to 1 if seats were deactivated after tickets were sold.
 */
export function calculateOccupancyRate(seatsSold: number, capacity: number): number | null {
  if (capacity <= 0) return null;
  if (seatsSold >= capacity) return 1;
  return Math.round((seatsSold / capacity) * OCCUPANCY_RATE_SCALE) / OCCUPANCY_RATE_SCALE;
}

/** Null when the entire period has no active screenings or revenue-bearing orders. */
export function summarizeDailyRows(rows: readonly DailyReportRow[]): ReportMetrics | null {
  if (!rows.length) return null;

  let revenue = 0;
  let ticketRevenue = 0;
  let concessionRevenue = 0;
  let retainedRevenue = 0;
  let ticketsSold = 0;
  let seatsSold = 0;
  let capacity = 0;
  let paidOrders = 0;
  let cancelledOrders = 0;

  for (const row of rows) {
    revenue += row.revenue;
    ticketRevenue += row.ticketRevenue;
    concessionRevenue += row.concessionRevenue;
    retainedRevenue += row.retainedRevenue;
    ticketsSold += row.ticketsSold;
    seatsSold += row.seatsSold;
    capacity += row.capacity;
    paidOrders += row.paidOrders;
    cancelledOrders += row.cancelledOrders;
  }

  return {
    revenue,
    ticketRevenue,
    concessionRevenue,
    retainedRevenue,
    ticketsSold,
    seatsSold,
    capacity,
    occupancyRate: calculateOccupancyRate(seatsSold, capacity),
    paidOrders,
    cancelledOrders,
  };
}

export function buildOverviewByDay(
  range: ReportDateRange,
  rows: readonly DailyReportRow[],
): ReportOverviewDay[] {
  const byDate = new Map(rows.map((row) => [row.showDate, row]));
  return listBusinessDates(range).map((date) => {
    const row = byDate.get(date);
    if (!row) {
      return {
        date,
        revenue: null,
        ticketsSold: null,
        capacity: null,
        occupancyRate: null,
      };
    }
    return {
      date,
      revenue: row.revenue,
      ticketsSold: row.ticketsSold,
      capacity: row.capacity,
      occupancyRate: calculateOccupancyRate(row.seatsSold, row.capacity),
    };
  });
}
