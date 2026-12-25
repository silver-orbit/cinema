import { FIXTURE_CINEMAS } from '@/features/orders-admin/orders.fixture';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';

// Shapes mirror #273 (GET /admin/reports/overview, docs/feature/reports.md)
// until backend endpoints merge to OpenAPI.
export type ReportFilterQuery = {
  from: string;
  to: string;
  cinemaId?: string;
  movieId?: string;
};

export type OverviewSummary = {
  revenue: number;
  ticketRevenue: number;
  concessionRevenue: number;
  retainedRevenue: number;
  ticketsSold: number;
  seatsSold: number;
  capacity: number;
  /** 0..1, null when the range had no seat capacity to measure. */
  occupancyRate: number | null;
  paidOrders: number;
  cancelledOrders: number;
};

export type OverviewDay = {
  date: string;
  /** null = no screenings ran that date — distinct from a real zero. */
  revenue: number | null;
  ticketsSold: number | null;
  capacity: number | null;
  occupancyRate: number | null;
};

export type OverviewReportResponse = {
  /** null = the range had no screenings at all — distinct from a real zero. */
  summary: OverviewSummary | null;
  previous: {
    from: string;
    to: string;
    summary: OverviewSummary | null;
  };
  byDay: OverviewDay[];
};

export const REPORT_MOVIES = [
  { id: 'aa000000-0000-4000-8000-000000000001', title: 'Stellar Odyssey', posterUrl: null },
  { id: 'aa000000-0000-4000-8000-000000000002', title: 'Midnight Circuit', posterUrl: null },
  { id: 'aa000000-0000-4000-8000-000000000003', title: 'Paper Lanterns', posterUrl: null },
  { id: 'aa000000-0000-4000-8000-000000000004', title: 'The Last Reel', posterUrl: null },
] as const;

/** Reports cover business dates up to today and 120 days back — outside that there is no data. */
export const REPORT_HISTORY_DAYS = 120;
const DAY_MS = 24 * 60 * 60 * 1000;
const MOVIE_WEIGHTS = [0.4, 0.3, 0.2, 0.1];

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

function roundRate(seatsSold: number, capacity: number): number | null {
  if (capacity <= 0) return null;
  return Math.min(1, Number((seatsSold / capacity).toFixed(4)));
}

type RawDay = {
  ticketRevenue: number;
  concessionRevenue: number;
  retainedRevenue: number;
  ticketsSold: number;
  seatsSold: number;
  capacity: number;
  paidOrders: number;
  cancelledOrders: number;
};

/** A date exists in the dataset when screenings ran that day. */
function rawDay(date: string, today: string): RawDay | null {
  if (date > today || date < addDays(today, -REPORT_HISTORY_DAYS)) return null;
  const rng = mulberry32(seedOf(date) * 2654435761);
  const roll = rng();
  // Every ~9th day is a real zero: screenings ran but nothing sold.
  if (roll < 1 / 9) {
    return {
      ticketRevenue: 0,
      concessionRevenue: 0,
      retainedRevenue: 0,
      ticketsSold: 0,
      seatsSold: 0,
      capacity: 80 + Math.floor(rng() * 120),
      paidOrders: 0,
      cancelledOrders: 0,
    };
  }
  const ticketsSold = 40 + Math.floor(rng() * 260);
  const coupleSeats = Math.floor(ticketsSold * (0.08 + rng() * 0.08));
  const seatsSold = ticketsSold + coupleSeats;
  const ticketRevenue = ticketsSold * (85000 + Math.floor(rng() * 30000));
  const concessionRevenue = Math.round(ticketRevenue * (0.18 + rng() * 0.12));
  const cancelledOrders = Math.floor(rng() * 5);
  const retainedRevenue = cancelledOrders * 36000;
  const paidOrders = Math.max(1, Math.floor(ticketsSold / (1.6 + rng())));
  const capacity = Math.max(seatsSold, Math.round(seatsSold / (0.22 + rng() * 0.6)));
  return {
    ticketRevenue,
    concessionRevenue,
    retainedRevenue,
    ticketsSold,
    seatsSold,
    capacity,
    paidOrders,
    cancelledOrders,
  };
}

function hashShare(id: string, lo: number, hi: number): number {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return lo + ((h % 1000) / 1000) * (hi - lo);
}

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

/** A range known to produce a real-zero day — stable for tests. */
export function fixtureZeroRange(today = businessToday()): { from: string; to: string } {
  for (let back = 0; back < REPORT_HISTORY_DAYS; back += 1) {
    const date = addDays(today, -back);
    const day = rawDay(date, today);
    if (day && day.ticketRevenue === 0 && day.retainedRevenue === 0) {
      return { from: date, to: date };
    }
  }
  return { from: today, to: today };
}

/** A range with no screenings at all — summary is null. */
export function fixtureNoDataRange(today = businessToday()): { from: string; to: string } {
  const before = addDays(today, -REPORT_HISTORY_DAYS - 10);
  return { from: before, to: addDays(before, 3) };
}

/** A range with screenings whose previous period lies outside history (previous.summary === null). */
export function fixtureNoPreviousRange(today = businessToday()): { from: string; to: string } {
  const start = addDays(today, -REPORT_HISTORY_DAYS);
  return { from: start, to: addDays(start, 3) };
}

export type ReportCinemaRef = { id: string; name: string };
export type ReportMovieRef = { id: string; title: string; posterUrl?: string | null };
export type ReportFixtureOptions = {
  cinemas?: readonly ReportCinemaRef[];
  movies?: readonly ReportMovieRef[];
};

const delay = () => new Promise((resolve) => setTimeout(resolve, 60));

function resolveScale(query: ReportFilterQuery, options?: ReportFixtureOptions) {
  const cinemas = options?.cinemas?.length ? options.cinemas : FIXTURE_CINEMAS;
  const movies = options?.movies?.length ? options.movies : REPORT_MOVIES;

  const cWeights = cinemaWeights(cinemas.length);
  const cinemaIdx = query.cinemaId ? cinemas.findIndex((c) => c.id === query.cinemaId) : -1;
  if (query.cinemaId && options?.cinemas?.length && cinemaIdx < 0) return null;
  const cinemaShare = query.cinemaId
    ? cinemaIdx >= 0
      ? cWeights[cinemaIdx]
      : hashShare(query.cinemaId, 0.2, 0.5)
    : 1;

  const mWeights = movieWeights(movies.length);
  const movieIdx = query.movieId ? movies.findIndex((m) => m.id === query.movieId) : -1;
  if (query.movieId && options?.movies?.length && movieIdx < 0) return null;
  const movieShare =
    movieIdx >= 0 ? mWeights[movieIdx] : query.movieId ? hashShare(query.movieId, 0.1, 0.4) : 1;

  return { cinemaShare, movieShare };
}

function buildPeriod(
  from: string,
  to: string,
  scale: number,
  today: string,
): { summary: OverviewSummary | null; byDay: OverviewDay[] } {
  const byDay: OverviewDay[] = [];
  let screenedDays = 0;
  let ticketRevenue = 0;
  let concessionRevenue = 0;
  let retainedRevenue = 0;
  let ticketsSold = 0;
  let seatsSold = 0;
  let capacity = 0;
  let paidOrders = 0;
  let cancelledOrders = 0;

  for (let date = from; date <= to; date = addDays(date, 1)) {
    const raw = rawDay(date, today);
    if (!raw) {
      byDay.push({ date, revenue: null, ticketsSold: null, capacity: null, occupancyRate: null });
      continue;
    }
    screenedDays += 1;
    const dayTicket = Math.round(raw.ticketRevenue * scale);
    const dayConcession = Math.round(raw.concessionRevenue * scale);
    const dayRetained = Math.round(raw.retainedRevenue * scale);
    const dayRevenue = dayTicket + dayConcession + dayRetained;
    const dayTickets = Math.round(raw.ticketsSold * scale);
    const daySeats = Math.max(dayTickets, Math.round(raw.seatsSold * scale));
    const dayCapacity = Math.round(raw.capacity * scale);

    byDay.push({
      date,
      revenue: dayRevenue,
      ticketsSold: dayTickets,
      capacity: dayCapacity,
      occupancyRate: roundRate(daySeats, dayCapacity),
    });

    ticketRevenue += dayTicket;
    concessionRevenue += dayConcession;
    retainedRevenue += dayRetained;
    ticketsSold += dayTickets;
    seatsSold += daySeats;
    capacity += dayCapacity;
    paidOrders += Math.round(raw.paidOrders * scale);
    cancelledOrders += Math.round(raw.cancelledOrders * scale);
  }

  return {
    summary:
      screenedDays === 0
        ? null
        : {
            revenue: ticketRevenue + concessionRevenue + retainedRevenue,
            ticketRevenue,
            concessionRevenue,
            retainedRevenue,
            ticketsSold,
            seatsSold,
            capacity,
            occupancyRate: roundRate(seatsSold, capacity),
            paidOrders,
            cancelledOrders,
          },
    byDay,
  };
}

function previousRange(from: string, to: string): { from: string; to: string } {
  const spanDays = Math.max(1, seedOf(to) - seedOf(from) + 1);
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -(spanDays - 1));
  return { from: prevFrom, to: prevTo };
}

export async function getOverviewReport(
  query: ReportFilterQuery,
  options?: ReportFixtureOptions,
): Promise<OverviewReportResponse> {
  await delay();
  const today = businessToday();
  const prev = previousRange(query.from, query.to);
  const resolved = resolveScale(query, options);
  if (!resolved) {
    return { summary: null, previous: { ...prev, summary: null }, byDay: [] };
  }

  const scale = resolved.cinemaShare * resolved.movieShare;
  const current = buildPeriod(query.from, query.to, scale, today);
  const prior = buildPeriod(prev.from, prev.to, scale, today);
  return {
    summary: current.summary,
    previous: { from: prev.from, to: prev.to, summary: prior.summary },
    byDay: current.byDay,
  };
}
