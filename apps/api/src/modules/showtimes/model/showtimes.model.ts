export const SHOWTIME_STATUSES = ['draft', 'published', 'cancelled'] as const;
export type ShowtimeStatus = (typeof SHOWTIME_STATUSES)[number];

export type Showtime = {
  id: string;
  cinemaId: string;
  roomId: string;
  layoutId: string;
  movieId: string;
  movieVersionId: string;
  startAt: Date;
  /** Generated business date (YYYY-MM-DD), starting at 05:00 in Vietnam. */
  readonly showDate: string;
  durationMinutes: number;
  prerollMinutes: number;
  endAt: Date;
  blockedUntil: Date;
  salesOpenAt: Date | null;
  salesCloseAt: Date;
  status: ShowtimeStatus;
  publishedAt: Date | null;
  cancelReason: string | null;
  cancelNote: string | null;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

/** Admin schedule filters; `from` and `to` are inclusive business dates. */
export type ListShowtimesParams = {
  page: number;
  limit: number;
  from: string;
  to: string;
  cinemaId?: string;
  roomId?: string;
  movieId?: string;
  status?: ShowtimeStatus;
};

export type ShowtimeUsage = {
  hasHistory: boolean;
  hasRunning: boolean;
  hasUpcoming: boolean;
};

/** A business day runs 05:00–05:00 in Vietnam, like the generated `show_date` column. */
export const BUSINESS_DAY_START_MINUTES = 5 * 60;
