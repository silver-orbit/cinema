export const MAX_REPORT_DAYS = 31;
export const DEFAULT_REPORT_DAYS = 7;

export const OCCUPANCY_RATE_SCALE = 10_000;

export const REPORT_TIME_SLOTS = ['morning', 'afternoon', 'evening', 'night'] as const;
export type ReportTimeSlot = (typeof REPORT_TIME_SLOTS)[number];

export const MOVIE_REPORT_SORTS = ['revenue', 'ticketsSold', 'occupancyRate'] as const;
export type MovieReportSort = (typeof MOVIE_REPORT_SORTS)[number];

export const DEFAULT_REPORT_PAGE = 1;
export const DEFAULT_MOVIE_REPORT_LIMIT = 20;
export const MAX_MOVIE_REPORT_LIMIT = 100;
export const DEFAULT_CONCESSION_REPORT_LIMIT = 10;
export const MAX_CONCESSION_REPORT_LIMIT = 50;

export const TIME_SLOT_MORNING_START_MINUTES = 5 * 60;
export const TIME_SLOT_AFTERNOON_START_MINUTES = 12 * 60;
export const TIME_SLOT_EVENING_START_MINUTES = 17 * 60;
export const TIME_SLOT_NIGHT_START_MINUTES = 21 * 60;

export type ReportDateRange = {
  /** First business date (`YYYY-MM-DD`), inclusive. */
  from: string;
  /** Last business date (`YYYY-MM-DD`), inclusive. */
  to: string;
};

/** Shared by every report endpoint. */
export type ReportFilter = ReportDateRange & {
  cinemaId?: string;
  movieId?: string;
};

export type MovieReportParams = ReportFilter & {
  sort: MovieReportSort;
  page: number;
  limit: number;
};

export type ConcessionReportParams = ReportFilter & {
  limit: number;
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

export type MovieReportRow = {
  movieId: string;
  movieTitle: string;
  posterUrl: string | null;
  showtimeCount: number;
  revenue: number;
  ticketsSold: number;
  seatsSold: number;
  capacity: number;
};

export type MovieReportItem = {
  movieId: string;
  movieTitle: string;
  posterUrl: string | null;
  showtimeCount: number;
  revenue: number;
  ticketsSold: number;
  occupancyRate: number | null;
};

export type CinemaReportRow = {
  cinemaId: string;
  cinemaName: string;
  showtimeCount: number;
  revenue: number;
  ticketsSold: number;
  seatsSold: number;
  capacity: number;
};

export type CinemaReportItem = {
  cinemaId: string;
  cinemaName: string;
  showtimeCount: number;
  revenue: number;
  ticketsSold: number;
  occupancyRate: number | null;
};

export type TimeSlotReportRow = {
  weekday: number;
  slot: ReportTimeSlot;
  showtimeCount: number;
  ticketsSold: number;
  seatsSold: number;
  capacity: number;
};

export type TimeSlotReportItem = {
  weekday: number;
  slot: ReportTimeSlot;
  showtimeCount: number;
  ticketsSold: number;
  occupancyRate: number | null;
};

export type ConcessionReportItem = {
  concessionId: string;
  name: string;
  quantity: number;
  revenue: number;
};
