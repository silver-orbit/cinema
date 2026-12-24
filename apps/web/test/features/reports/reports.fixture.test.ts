import { describe, expect, it } from 'vitest';
import { FIXTURE_CINEMAS } from '@/features/orders-admin/orders.fixture';
import {
  fixtureNoDataRange,
  fixtureZeroRange,
  getReport,
  REPORT_MOVIES,
  type ReportQuery,
} from '@/features/reports/reports.fixture';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';

const today = businessToday();
const daysAgo = (n: number) =>
  new Date(Date.parse(`${today}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
const lastWeek: ReportQuery = { from: daysAgo(6), to: today };

const screened = (r: Awaited<ReturnType<typeof getReport>>) =>
  r.byDay.filter((d) => d.revenue !== null);
const sum = (xs: (number | null)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);

const COMBOS: ReportQuery[] = [
  lastWeek,
  { ...lastWeek, cinemaId: FIXTURE_CINEMAS[0].id },
  { ...lastWeek, cinemaId: FIXTURE_CINEMAS[2].id, movieId: REPORT_MOVIES[1].id },
  { ...lastWeek, movieId: REPORT_MOVIES[0].id },
];

describe('getReport', () => {
  it.each(COMBOS)('summary equals the sum of byDay for %j', async (query) => {
    const report = await getReport(query);
    expect(report.byDay.length).toBeGreaterThan(0);
    const days = screened(report);
    expect(days.length).toBeGreaterThan(0);
    expect(report.summary!.revenue).toBe(sum(report.byDay.map((d) => d.revenue)));
    expect(report.summary!.ticketsSold).toBe(sum(report.byDay.map((d) => d.ticketsSold)));
    expect(report.summary!.occupancyRate).toBeCloseTo(
      sum(days.map((d) => d.ticketsSold)) / sum(days.map((d) => d.capacity)),
      10,
    );
  });

  it('emits one byDay entry per date, nulls for dates without screenings', async () => {
    const range = fixtureNoDataRange();
    const report = await getReport({ from: range.from, to: range.to });
    expect(report.byDay).toHaveLength(4);
    expect(report.byDay.every((d) => d.revenue === null && d.ticketsSold === null)).toBe(true);
    expect(report.summary).toBeNull();
    expect(report.byMovie).toHaveLength(0);
  });

  it('keeps a real-zero day at 0, not null', async () => {
    const range = fixtureZeroRange();
    const report = await getReport({ from: range.from, to: range.to });
    const day = report.byDay[0];
    expect(day.revenue).toBe(0);
    expect(day.ticketsSold).toBe(0);
    expect(day.capacity).toBeGreaterThan(0);
    expect(day.occupancyRate).toBe(0);
    expect(report.summary).not.toBeNull();
    expect(report.summary!.revenue).toBe(0);
    expect(report.summary!.occupancyRate).toBe(0);
  });

  it('scales cancelled and refunded with the cinema filter', async () => {
    // long enough that at least one cancelled/refunded order exists
    const query = { from: daysAgo(29), to: today };
    const all = await getReport(query);
    const one = await getReport({ ...query, cinemaId: FIXTURE_CINEMAS[0].id });
    expect(all.summary!.ordersCancelled + all.summary!.ordersRefunded).toBeGreaterThan(0);
    expect(one.summary!.ordersCancelled).toBeLessThanOrEqual(all.summary!.ordersCancelled);
    expect(one.summary!.ordersRefunded).toBeLessThanOrEqual(all.summary!.ordersRefunded);
  });

  it('responds to the movie filter in both totals and occupancy', async () => {
    const all = await getReport(lastWeek);
    const filtered = await getReport({ ...lastWeek, movieId: REPORT_MOVIES[0].id });
    expect(filtered.summary!.revenue).toBeLessThan(all.summary!.revenue);
    expect(filtered.summary!.ticketsSold).toBeLessThan(all.summary!.ticketsSold);
    // occupancy = scaled tickets / scaled capacity, so it stays in a sane band
    expect(filtered.summary!.occupancyRate!).toBeGreaterThan(0);
    expect(filtered.summary!.occupancyRate!).toBeLessThanOrEqual(1);
    expect(filtered.byMovie).toHaveLength(1);
    expect(filtered.byMovie[0].movieId).toBe(REPORT_MOVIES[0].id);
  });

  it('supports real API refs via options and returns null summary for unknown ids', async () => {
    const realCinema = { id: 'aa000000-0000-4000-8000-00000000ffff', name: 'Real Cinema' };
    const otherCinema = { id: 'aa000000-0000-4000-8000-00000000fffe', name: 'Other Cinema' };
    const [a, b, all] = await Promise.all([
      getReport({ ...lastWeek, cinemaId: realCinema.id }, { cinemas: [realCinema, otherCinema] }),
      getReport({ ...lastWeek, cinemaId: realCinema.id }, { cinemas: [realCinema, otherCinema] }),
      getReport(lastWeek, { cinemas: [realCinema, otherCinema] }),
    ]);
    expect(a.summary!.revenue).toBe(b.summary!.revenue);
    expect(a.summary!.revenue).toBeGreaterThan(0);
    expect(a.summary!.revenue).toBeLessThan(all.summary!.revenue);

    const realMovie = { id: 'bb000000-0000-4000-8000-00000000ffff', title: 'Real Movie' };
    const otherMovie = { id: 'bb000000-0000-4000-8000-00000000fffe', title: 'Other Movie' };
    const byMovie = await getReport(
      { ...lastWeek, movieId: realMovie.id },
      { movies: [realMovie, otherMovie] },
    );
    expect(byMovie.summary!.revenue).toBeGreaterThan(0);
    expect(byMovie.summary!.revenue).toBeLessThan(all.summary!.revenue);
    expect(byMovie.byMovie).toHaveLength(1);
    expect(byMovie.byMovie[0].movieId).toBe(realMovie.id);

    const unknown = await getReport({ ...lastWeek, cinemaId: realCinema.id });
    expect(unknown.summary).toBeNull();
    expect(unknown.byDay).toEqual([]);
    expect(unknown.byMovie).toEqual([]);
  });
});
