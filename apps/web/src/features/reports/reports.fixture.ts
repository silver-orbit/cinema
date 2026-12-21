import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import { FIXTURE_CINEMAS } from '@/features/orders-admin/orders.fixture';

// Provisional shapes until #214 publishes the reports API contract.
export type ReportQuery = { cinemaId?: string; movieId?: string; from: string; to: string };

export type ReportSummary = {
  revenue: number;
  ticketsSold: number;
  ordersPaid: number;
  ordersCancelled: number;
  ordersRefunded: number;
  /** 0..1, null when the range had no seat capacity to measure. */
  occupancyRate: number | null;
};

export type ReportDay = {
  date: string;
  revenue: number;
  ticketsSold: number;
  occupancyRate: number | null;
};

export type ReportMovie = {
  movieId: string;
  movieTitle: string;
  revenue: number;
  ticketsSold: number;
};

export type ReportResponse = {
  /** null = the range had no screenings at all — distinct from a real zero. */
  summary: ReportSummary | null;
  byDay: ReportDay[];
  byMovie: ReportMovie[];
};

export const REPORT_MOVIES = [
  { id: 'aa000000-0000-4000-8000-000000000001', title: 'Stellar Odyssey' },
  { id: 'aa000000-0000-4000-8000-000000000002', title: 'Midnight Circuit' },
  { id: 'aa000000-0000-4000-8000-000000000003', title: 'Paper Lanterns' },
  { id: 'aa000000-0000-4000-8000-000000000004', title: 'The Last Reel' },
] as const;

/** Reports cover business dates up to today and 120 days back — outside that there is no data. */
export const REPORT_HISTORY_DAYS = 120;
const DAY_MS = 24 * 60 * 60 * 1000;

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const seedOf = (date: string) => Math.floor(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

type RawDay = {
  revenue: number;
  ticketsSold: number;
  ordersPaid: number;
  ordersCancelled: number;
  ordersRefunded: number;
  occupancyRate: number | null;
};

/** A date exists in the dataset when screenings ran that day. */
function rawDay(date: string, today: string): RawDay | null {
  if (date > today || date < addDays(today, -REPORT_HISTORY_DAYS)) return null;
  const rng = mulberry32(seedOf(date) * 2654435761);
  const roll = rng();
  // Every ~9th day is a real zero: screenings ran but nothing sold, no capacity.
  if (roll < 1 / 9) {
    return {
      revenue: 0,
      ticketsSold: 0,
      ordersPaid: 0,
      ordersCancelled: 0,
      ordersRefunded: 0,
      occupancyRate: null,
    };
  }
  const ticketsSold = 40 + Math.floor(rng() * 260);
  const ordersPaid = Math.max(1, Math.floor(ticketsSold / (1.6 + rng())));
  return {
    revenue: ticketsSold * (85000 + Math.floor(rng() * 40000)),
    ticketsSold,
    ordersPaid,
    ordersCancelled: Math.floor(rng() * 6),
    ordersRefunded: rng() < 0.15 ? Math.floor(rng() * 3) : 0,
    occupancyRate: 0.2 + Math.floor(rng() * 65) / 100,
  };
}

const MOVIE_WEIGHTS = [0.4, 0.3, 0.2, 0.1];

/** A range known to produce a real-zero day — stable for tests. */
export function fixtureZeroRange(today = businessToday()): { from: string; to: string } {
  for (let back = 0; back < REPORT_HISTORY_DAYS; back += 1) {
    const date = addDays(today, -back);
    const day = rawDay(date, today);
    if (day && day.revenue === 0) return { from: date, to: date };
  }
  return { from: today, to: today };
}

/** A range with no screenings at all — summary is null. */
export function fixtureNoDataRange(today = businessToday()): { from: string; to: string } {
  const before = addDays(today, -REPORT_HISTORY_DAYS - 10);
  return { from: before, to: addDays(before, 3) };
}

const delay = () => new Promise((resolve) => setTimeout(resolve, 120));

export async function getReport(query: ReportQuery): Promise<ReportResponse> {
  await delay();
  const today = businessToday();
  const cinemaShare = query.cinemaId
    ? FIXTURE_CINEMAS.findIndex((c) => c.id === query.cinemaId) >= 0
      ? 0.25 + FIXTURE_CINEMAS.findIndex((c) => c.id === query.cinemaId) * 0.1
      : 0
    : 1;
  const movieIndex = query.movieId ? REPORT_MOVIES.findIndex((m) => m.id === query.movieId) : -1;
  const movieShare = movieIndex >= 0 ? MOVIE_WEIGHTS[movieIndex] : 1;

  const byDay: ReportDay[] = [];
  const totals = {
    revenue: 0,
    ticketsSold: 0,
    ordersPaid: 0,
    ordersCancelled: 0,
    ordersRefunded: 0,
  };
  const occupancySamples: number[] = [];
  const movieTotals = new Map<string, { revenue: number; ticketsSold: number }>();

  for (let date = query.from; date <= query.to; date = addDays(date, 1)) {
    const raw = rawDay(date, today);
    if (!raw) continue;
    const scale = cinemaShare * movieShare;
    const dayRevenue = Math.round(raw.revenue * scale);
    const dayTickets = Math.round(raw.ticketsSold * scale);
    byDay.push({
      date,
      revenue: dayRevenue,
      ticketsSold: dayTickets,
      occupancyRate: raw.occupancyRate,
    });
    totals.revenue += Math.round(raw.revenue * scale);
    totals.ticketsSold += Math.round(raw.ticketsSold * scale);
    totals.ordersPaid += Math.round(raw.ordersPaid * scale);
    totals.ordersCancelled += raw.ordersCancelled;
    totals.ordersRefunded += raw.ordersRefunded;
    if (raw.occupancyRate !== null) occupancySamples.push(raw.occupancyRate);

    REPORT_MOVIES.forEach((movie, i) => {
      if (movieIndex >= 0 && i !== movieIndex) return;
      const share = cinemaShare * MOVIE_WEIGHTS[i];
      const entry = movieTotals.get(movie.id) ?? { revenue: 0, ticketsSold: 0 };
      entry.revenue += Math.round(raw.revenue * share);
      entry.ticketsSold += Math.round(raw.ticketsSold * share);
      movieTotals.set(movie.id, entry);
    });
  }

  const byMovie = REPORT_MOVIES.filter((m) => movieTotals.has(m.id)).map((m) => ({
    movieId: m.id,
    movieTitle: m.title,
    ...movieTotals.get(m.id)!,
  }));

  return {
    summary:
      byDay.length === 0
        ? null
        : {
            ...totals,
            occupancyRate:
              occupancySamples.length === 0
                ? null
                : occupancySamples.reduce((a, b) => a + b, 0) / occupancySamples.length,
          },
    byDay,
    byMovie,
  };
}
