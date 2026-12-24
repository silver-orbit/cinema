import { describe, expect, it } from 'vitest';
import { FIXTURE_CINEMAS } from '@/features/orders-admin/orders.fixture';
import {
  fixtureNoDataRange,
  fixtureNoPreviousRange,
  fixtureZeroRange,
  getCinemaComparisonReport,
  getConcessionsReport,
  getMovieRankingsReport,
  getOverviewReport,
  getTimeSlotsReport,
  REPORT_MOVIES,
  type ReportFilterQuery,
} from '@/features/reports/reports.fixture';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';

const today = businessToday();
const daysAgo = (n: number) =>
  new Date(Date.parse(`${today}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
const lastWeek: ReportFilterQuery = { from: daysAgo(6), to: today };

const sum = (xs: (number | null)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);

const COMBOS: ReportFilterQuery[] = [
  lastWeek,
  { ...lastWeek, cinemaId: FIXTURE_CINEMAS[0].id },
  { ...lastWeek, cinemaId: FIXTURE_CINEMAS[2].id, movieId: REPORT_MOVIES[1].id },
  { ...lastWeek, movieId: REPORT_MOVIES[0].id },
];

describe('reports fixtures (#273 & #274)', () => {
  it.each(COMBOS)(
    'overview summary matches byDay sums and revenue components for %j',
    async (query) => {
      const report = await getOverviewReport(query);
      expect(report.byDay).toHaveLength(7);
      expect(report.summary).not.toBeNull();

      const s = report.summary!;
      expect(s.revenue).toBe(s.ticketRevenue + s.concessionRevenue + s.retainedRevenue);
      expect(s.revenue).toBe(sum(report.byDay.map((d) => d.revenue)));
      expect(s.ticketsSold).toBe(sum(report.byDay.map((d) => d.ticketsSold)));
      expect(s.seatsSold).toBeGreaterThanOrEqual(s.ticketsSold);
      expect(s.occupancyRate).toBeCloseTo(s.seatsSold / s.capacity, 4);
      expect(report.previous.from).toBe(daysAgo(13));
      expect(report.previous.to).toBe(daysAgo(7));
      expect(report.previous.summary).not.toBeNull();
    },
  );

  it('emits one byDay entry per date with nulls when no screenings ran', async () => {
    const range = fixtureNoDataRange();
    const report = await getOverviewReport({ from: range.from, to: range.to });
    expect(report.byDay).toHaveLength(4);
    expect(report.byDay.every((d) => d.revenue === null && d.ticketsSold === null)).toBe(true);
    expect(report.summary).toBeNull();
  });

  it('returns null previous.summary when the prior window has no screenings', async () => {
    const range = fixtureNoPreviousRange();
    const report = await getOverviewReport(range);
    expect(report.summary).not.toBeNull();
    expect(report.previous.summary).toBeNull();
  });

  it('keeps a real-zero day at 0, not null', async () => {
    const range = fixtureZeroRange();
    const report = await getOverviewReport(range);
    const day = report.byDay[0];
    expect(day.revenue).toBe(0);
    expect(day.ticketsSold).toBe(0);
    expect(day.capacity).toBeGreaterThan(0);
    expect(day.occupancyRate).toBe(0);
    expect(report.summary).not.toBeNull();
    expect(report.summary!.revenue).toBe(0);
    expect(report.summary!.occupancyRate).toBe(0);
  });

  it('sorts and paginates movie rankings', async () => {
    const byRev = await getMovieRankingsReport({ ...lastWeek, sort: 'revenue', page: 1, limit: 2 });
    expect(byRev.data).toHaveLength(2);
    expect(byRev.meta.total).toBe(REPORT_MOVIES.length);
    expect(byRev.meta.totalPages).toBe(2);
    expect(byRev.data[0].revenue).toBeGreaterThanOrEqual(byRev.data[1].revenue);

    const byTickets = await getMovieRankingsReport({ ...lastWeek, sort: 'ticketsSold' });
    expect(byTickets.data[0].ticketsSold).toBeGreaterThanOrEqual(byTickets.data[1].ticketsSold);
  });

  it('returns cinema comparison, time slots (only screened cells), and concessions', async () => {
    const [cinemas, slots, concessions] = await Promise.all([
      getCinemaComparisonReport(lastWeek),
      getTimeSlotsReport(lastWeek),
      getConcessionsReport({ ...lastWeek, limit: 3 }),
    ]);

    expect(cinemas).toHaveLength(FIXTURE_CINEMAS.length);
    expect(cinemas[0].revenue).toBeGreaterThanOrEqual(cinemas[1].revenue);

    expect(slots.length).toBeGreaterThan(0);
    expect(slots.some((s) => s.weekday === 1 && s.slot === 'morning')).toBe(false);

    expect(concessions).toHaveLength(3);
    expect(concessions[0].revenue).toBeGreaterThanOrEqual(concessions[1].revenue);
  });

  it('derives deterministic shares for ids outside the fixture lists', async () => {
    const unknownCinema = 'aa000000-0000-4000-8000-00000000ffff';
    const [a, b, all] = await Promise.all([
      getOverviewReport({ ...lastWeek, cinemaId: unknownCinema }),
      getOverviewReport({ ...lastWeek, cinemaId: unknownCinema }),
      getOverviewReport(lastWeek),
    ]);
    expect(a.summary!.revenue).toBe(b.summary!.revenue);
    expect(a.summary!.revenue).toBeGreaterThan(0);
    expect(a.summary!.revenue).toBeLessThan(all.summary!.revenue);

    const unknownMovie = 'bb000000-0000-4000-8000-00000000ffff';
    const movies = await getMovieRankingsReport({ ...lastWeek, movieId: unknownMovie });
    expect(movies.data).toHaveLength(1);
    expect(movies.data[0].movieId).toBe(unknownMovie);
  });
});
