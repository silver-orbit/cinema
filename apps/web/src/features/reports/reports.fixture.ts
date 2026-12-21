import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';

export const FIXTURE_CINEMAS = [
  { id: 'c0000000-0000-4000-8000-000000000001', name: 'CTS Nguyen Hue' },
  { id: 'c0000000-0000-4000-8000-000000000002', name: 'CTS Landmark' },
  { id: 'c0000000-0000-4000-8000-000000000003', name: 'CTS Thu Duc' },
] as const;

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
  /** null = no screenings ran that date — distinct from a real zero. */
  revenue: number | null;
  ticketsSold: number | null;
  capacity: number | null;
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
  /** seats offered that day — occupancy is tickets / capacity. */
  capacity: number;
  ordersPaid: number;
  ordersCancelled: number;
  ordersRefunded: number;
};

/** A date exists in the dataset when screenings ran that day. */
function rawDay(date: string, today: string): RawDay | null {
  if (date > today || date < addDays(today, -REPORT_HISTORY_DAYS)) return null;
  const rng = mulberry32(seedOf(date) * 2654435761);
  const roll = rng();
  // Every ~9th day is a real zero: screenings ran but nothing sold.
  if (roll < 1 / 9) {
    return {
      revenue: 0,
      ticketsSold: 0,
      capacity: 80 + Math.floor(rng() * 120),
      ordersPaid: 0,
      ordersCancelled: 0,
      ordersRefunded: 0,
    };
  }
  const ticketsSold = 40 + Math.floor(rng() * 260);
  const ordersPaid = Math.max(1, Math.floor(ticketsSold / (1.6 + rng())));
  return {
    revenue: ticketsSold * (85000 + Math.floor(rng() * 40000)),
    ticketsSold,
    // capacity vs tickets lands occupancy around 20–85%
    capacity: Math.max(ticketsSold, Math.round(ticketsSold / (0.2 + rng() * 0.65))),
    ordersPaid,
    ordersCancelled: Math.floor(rng() * 6),
    ordersRefunded: rng() < 0.15 ? Math.floor(rng() * 3) : 0,
  };
}

const MOVIE_WEIGHTS = [0.4, 0.3, 0.2, 0.1];

/** Deterministic pseudo-share for entity ids the fixture doesn't know (e.g. real API cinemas). */
function hashShare(id: string, lo: number, hi: number): number {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return lo + ((h % 1000) / 1000) * (hi - lo);
}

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

export type ReportCinemaRef = { id: string; name: string };
export type ReportMovieRef = { id: string; title: string };
export type ReportFixtureOptions = {
  cinemas?: readonly ReportCinemaRef[];
  movies?: readonly ReportMovieRef[];
};

const EMPTY_REPORT: ReportResponse = { summary: null, byDay: [], byMovie: [] };

const delay = () => new Promise((resolve) => setTimeout(resolve, 120));

function cinemaWeights(count: number): number[] {
  const raw = Array.from({ length: count }, (_, i) => 1 + (i % 3) * 0.4);
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map((w) => w / sum);
}

function movieWeights(count: number): number[] {
  const raw = Array.from({ length: count }, (_, i) => MOVIE_WEIGHTS[i % MOVIE_WEIGHTS.length]);
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map((w) => w / sum);
}

export async function getReport(
  query: ReportQuery,
  options?: ReportFixtureOptions,
): Promise<ReportResponse> {
  await delay();
  const today = businessToday();
  const cinemas = options?.cinemas?.length ? options.cinemas : FIXTURE_CINEMAS;
  const movies = options?.movies?.length ? options.movies : REPORT_MOVIES;

  const cinemaIdx = query.cinemaId ? cinemas.findIndex((c) => c.id === query.cinemaId) : -1;
  if (query.cinemaId && options?.cinemas?.length && cinemaIdx < 0) return EMPTY_REPORT;
  const cinemaShare = query.cinemaId
    ? cinemaIdx >= 0
      ? cinemaWeights(cinemas.length)[cinemaIdx]
      : hashShare(query.cinemaId, 0.2, 0.5)
    : 1;

  const weights = movieWeights(movies.length);
  const movieIndex = query.movieId ? movies.findIndex((m) => m.id === query.movieId) : -1;
  if (query.movieId && options?.movies?.length && movieIndex < 0) return EMPTY_REPORT;
  const movieShare =
    movieIndex >= 0
      ? weights[movieIndex]
      : query.movieId
        ? hashShare(query.movieId, 0.1, 0.4)
        : 1;

  const byDay: ReportDay[] = [];
  const totals = {
    revenue: 0,
    ticketsSold: 0,
    ordersPaid: 0,
    ordersCancelled: 0,
    ordersRefunded: 0,
  };
  let screenedDays = 0;
  let capacityTotal = 0;
  const movieTotals = new Map<string, { revenue: number; ticketsSold: number }>();
  const scale = cinemaShare * movieShare;

  for (let date = query.from; date <= query.to; date = addDays(date, 1)) {
    const raw = rawDay(date, today);
    if (!raw) {
      byDay.push({ date, revenue: null, ticketsSold: null, capacity: null, occupancyRate: null });
      continue;
    }
    screenedDays += 1;
    const dayRevenue = Math.round(raw.revenue * scale);
    const dayTickets = Math.round(raw.ticketsSold * scale);
    const dayCapacity = Math.round(raw.capacity * scale);
    byDay.push({
      date,
      revenue: dayRevenue,
      ticketsSold: dayTickets,
      capacity: dayCapacity,
      occupancyRate: dayCapacity > 0 ? dayTickets / dayCapacity : null,
    });
    totals.revenue += dayRevenue;
    totals.ticketsSold += dayTickets;
    totals.ordersPaid += Math.round(raw.ordersPaid * scale);
    totals.ordersCancelled += Math.round(raw.ordersCancelled * scale);
    totals.ordersRefunded += Math.round(raw.ordersRefunded * scale);
    capacityTotal += dayCapacity;

    if (query.movieId && movieIndex < 0) {
      const entry = movieTotals.get(query.movieId) ?? { revenue: 0, ticketsSold: 0 };
      entry.revenue += dayRevenue;
      entry.ticketsSold += dayTickets;
      movieTotals.set(query.movieId, entry);
    }
    movies.forEach((movie, i) => {
      if (query.movieId && i !== movieIndex) return;
      const share = cinemaShare * weights[i];
      const entry = movieTotals.get(movie.id) ?? { revenue: 0, ticketsSold: 0 };
      entry.revenue += Math.round(raw.revenue * share);
      entry.ticketsSold += Math.round(raw.ticketsSold * share);
      movieTotals.set(movie.id, entry);
    });
  }

  const byMovie: ReportMovie[] = movies
    .filter((m) => movieTotals.has(m.id))
    .map((m) => ({
      movieId: m.id,
      movieTitle: m.title,
      ...movieTotals.get(m.id)!,
    }));
  // a movie id outside the fixture list (real API movie) still gets a row
  if (query.movieId && movieIndex < 0 && movieTotals.has(query.movieId)) {
    byMovie.push({
      movieId: query.movieId,
      movieTitle: 'Selected movie',
      ...movieTotals.get(query.movieId)!,
    });
  }

  return {
    summary:
      screenedDays === 0
        ? null
        : {
            ...totals,
            occupancyRate: capacityTotal > 0 ? totals.ticketsSold / capacityTotal : null,
          },
    byDay,
    byMovie,
  };
}
