import { describe, expect, it } from 'vitest';
import { FIXTURE_CINEMAS } from '@/features/orders-admin/orders.fixture';
import {
  fixtureNoDataRange,
  fixtureNoPreviousRange,
  fixtureZeroRange,
  getOverviewReport,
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

describe('overview report fixture (#273)', () => {
  it.each(COMBOS)('summary matches byDay sums and revenue components for %j', async (query) => {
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
  });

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
  });
});
