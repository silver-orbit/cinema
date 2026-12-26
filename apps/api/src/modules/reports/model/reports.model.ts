export const MAX_REPORT_DAYS = 31;
export const DEFAULT_REPORT_DAYS = 7;

/** Business day starts at 05:00 in Vietnam, matching the generated `showtimes.show_date` column. */
export const BUSINESS_DAY_OFFSET_HOURS = 5;
export const OCCUPANCY_RATE_SCALE = 10_000;

export type ReportDateRange = {
  /** First business date (`YYYY-MM-DD`), inclusive. */
  from: string;
  /** Last business date (`YYYY-MM-DD`), inclusive. */
  to: string;
};

/** Common filter shared across report endpoints (#273, #274). */
export type ReportFilter = ReportDateRange & {
  cinemaId?: string;
  movieId?: string;
};

export type ReportMetrics = {
  revenue: number;
  ticketRevenue: number;
  concessionRevenue: number;
  retainedRevenue: number;
  ticketsSold: number;
  seatsSold: number;
  capacity: number;
  occupancyRate: number | null;
  paidOrders: number;
  cancelledOrders: number;
};

/** Pre-aggregated daily totals for business dates that have published screenings or revenue. */
export type DailyReportRow = {
  showDate: string;
  showtimeCount: number;
  revenue: number;
  ticketRevenue: number;
  concessionRevenue: number;
  retainedRevenue: number;
  ticketsSold: number;
  seatsSold: number;
  capacity: number;
  paidOrders: number;
  cancelledOrders: number;
};

export type ReportOverviewDay = {
  date: string;
  revenue: number | null;
  ticketsSold: number | null;
  capacity: number | null;
  occupancyRate: number | null;
};

export type ReportPreviousPeriod = ReportDateRange & {
  summary: ReportMetrics | null;
};

export type ReportOverview = {
  summary: ReportMetrics | null;
  previous: ReportPreviousPeriod;
  byDay: ReportOverviewDay[];
};
