import { todayInVietnam } from '@/common/calendar';
import { BUSINESS_DAY_START_MINUTES } from '@/modules/showtimes';
import {
  DEFAULT_REPORT_DAYS,
  OCCUPANCY_RATE_SCALE,
  TIME_SLOT_AFTERNOON_START_MINUTES,
  TIME_SLOT_EVENING_START_MINUTES,
  TIME_SLOT_MORNING_START_MINUTES,
  TIME_SLOT_NIGHT_START_MINUTES,
  type CinemaReportItem,
  type CinemaReportRow,
  type DailyReportRow,
  type MovieReportItem,
  type MovieReportRow,
  type ReportDateRange,
  type ReportMetrics,
  type ReportOverviewDay,
  type ReportTimeSlot,
  type TimeSlotReportItem,
  type TimeSlotReportRow,
} from '../model/reports.model';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const MINUTES_PER_DAY = 1_440;

function formatUtcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Matches `showtimes.show_date`: 00:30 on Sunday still belongs to Saturday. */
export function currentBusinessDate(now: Date): string {
  return todayInVietnam(new Date(now.getTime() - BUSINESS_DAY_START_MINUTES * MINUTE_MS));
}

export function defaultReportDateRange(todayBusinessDate: string): ReportDateRange {
  const todayMs = Date.parse(todayBusinessDate);
  return {
    from: formatUtcDate(todayMs - (DEFAULT_REPORT_DAYS - 1) * DAY_MS),
    to: todayBusinessDate,
  };
}

/** Preceding contiguous period with the exact same inclusive day count. */
export function previousDateRange({ from, to }: ReportDateRange): ReportDateRange {
  const fromMs = Date.parse(from);
  const toMs = Date.parse(to);
  const spanDays = Math.round((toMs - fromMs) / DAY_MS) + 1;
  return {
    from: formatUtcDate(fromMs - spanDays * DAY_MS),
    to: formatUtcDate(fromMs - DAY_MS),
  };
}

export function listBusinessDates({ from, to }: ReportDateRange): string[] {
  const fromMs = Date.parse(from);
  const toMs = Date.parse(to);
  const spanDays = Math.round((toMs - fromMs) / DAY_MS) + 1;
  return Array.from({ length: spanDays }, (_, index) => formatUtcDate(fromMs + index * DAY_MS));
}

/** Seats retired after they were sold can push the rate above 1, so it is capped. */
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

/** ISO weekday from 1 (Monday) to 7 (Sunday) for a `YYYY-MM-DD` business date. */
export function businessDateWeekday(showDate: string): number {
  const utcDay = new Date(Date.parse(showDate)).getUTCDay();
  return utcDay === 0 ? 7 : utcDay;
}

/**
 * Classifies screening start time (minutes from midnight, Vietnam time):
 * - morning:   05:00 <= t < 12:00
 * - afternoon: 12:00 <= t < 17:00
 * - evening:   17:00 <= t < 21:00
 * - night:     21:00 <= t < 05:00 (next day)
 */
export function classifyTimeSlot(minutesFromMidnight: number): ReportTimeSlot {
  const normalized = ((minutesFromMidnight % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  if (normalized >= TIME_SLOT_NIGHT_START_MINUTES || normalized < TIME_SLOT_MORNING_START_MINUTES) {
    return 'night';
  }
  if (normalized >= TIME_SLOT_EVENING_START_MINUTES) {
    return 'evening';
  }
  if (normalized >= TIME_SLOT_AFTERNOON_START_MINUTES) {
    return 'afternoon';
  }
  return 'morning';
}

export function toMovieReportItem(row: MovieReportRow): MovieReportItem {
  return {
    movieId: row.movieId,
    movieTitle: row.movieTitle,
    posterUrl: row.posterUrl,
    showtimeCount: row.showtimeCount,
    revenue: row.revenue,
    ticketsSold: row.ticketsSold,
    occupancyRate: calculateOccupancyRate(row.seatsSold, row.capacity),
  };
}

export function toCinemaReportItem(row: CinemaReportRow): CinemaReportItem {
  return {
    cinemaId: row.cinemaId,
    cinemaName: row.cinemaName,
    showtimeCount: row.showtimeCount,
    revenue: row.revenue,
    ticketsSold: row.ticketsSold,
    occupancyRate: calculateOccupancyRate(row.seatsSold, row.capacity),
  };
}

export function toTimeSlotReportItem(row: TimeSlotReportRow): TimeSlotReportItem {
  return {
    weekday: row.weekday,
    slot: row.slot,
    showtimeCount: row.showtimeCount,
    ticketsSold: row.ticketsSold,
    occupancyRate: calculateOccupancyRate(row.seatsSold, row.capacity),
  };
}
