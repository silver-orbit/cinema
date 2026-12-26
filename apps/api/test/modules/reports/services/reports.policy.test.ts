import {
  buildOverviewByDay,
  businessDateWeekday,
  calculateOccupancyRate,
  classifyTimeSlot,
  currentBusinessDate,
  defaultReportDateRange,
  listBusinessDates,
  previousDateRange,
  summarizeDailyRows,
  toCinemaReportItem,
  toMovieReportItem,
  toTimeSlotReportItem,
} from '@/modules/reports/services/reports.policy';
import type { DailyReportRow } from '@/modules/reports/model/reports.model';
import { describe, expect, it } from 'vitest';

function makeDailyRow(overrides: Partial<DailyReportRow> & { showDate: string }): DailyReportRow {
  return {
    showtimeCount: 1,
    revenue: 0,
    ticketRevenue: 0,
    concessionRevenue: 0,
    retainedRevenue: 0,
    ticketsSold: 0,
    seatsSold: 0,
    capacity: 100,
    paidOrders: 0,
    cancelledOrders: 0,
    ...overrides,
  };
}

describe('reports policy', () => {
  describe('currentBusinessDate', () => {
    it('keeps 00:30 Sunday in Saturday business date', () => {
      // 2026-12-20 is Sunday; 00:30+07:00 is before 05:00 boundary.
      expect(currentBusinessDate(new Date('2026-12-20T00:30:00+07:00'))).toBe('2026-12-19');
      expect(currentBusinessDate(new Date('2026-12-20T04:59:59+07:00'))).toBe('2026-12-19');
    });

    it('rolls over to the new business date at 05:00 in Vietnam', () => {
      expect(currentBusinessDate(new Date('2026-12-20T05:00:00+07:00'))).toBe('2026-12-20');
    });
  });

  describe('defaultReportDateRange and previousDateRange', () => {
    it('returns 7 inclusive business days ending today', () => {
      expect(defaultReportDateRange('2026-12-20')).toEqual({
        from: '2026-12-14',
        to: '2026-12-20',
      });
    });

    it('computes the immediately preceding contiguous period of equal length', () => {
      expect(previousDateRange({ from: '2026-12-18', to: '2026-12-24' })).toEqual({
        from: '2026-12-11',
        to: '2026-12-17',
      });
      expect(previousDateRange({ from: '2026-12-18', to: '2026-12-18' })).toEqual({
        from: '2026-12-17',
        to: '2026-12-17',
      });
    });

    it('lists every business date inclusively', () => {
      expect(listBusinessDates({ from: '2026-12-30', to: '2027-01-02' })).toEqual([
        '2026-12-30',
        '2026-12-31',
        '2027-01-01',
        '2027-01-02',
      ]);
    });
  });

  describe('calculateOccupancyRate', () => {
    it('returns null when capacity is zero', () => {
      expect(calculateOccupancyRate(0, 0)).toBeNull();
      expect(calculateOccupancyRate(2, 0)).toBeNull();
    });

    it('rounds to 4 decimal places and clamps values above 1 to 1', () => {
      expect(calculateOccupancyRate(131, 640)).toBe(0.2047);
      expect(calculateOccupancyRate(0, 90)).toBe(0);
      expect(calculateOccupancyRate(55, 50)).toBe(1);
    });
  });

  describe('summarizeDailyRows and buildOverviewByDay', () => {
    it('returns null summary when there are no rows', () => {
      expect(summarizeDailyRows([])).toBeNull();
    });

    it('sums daily metrics and aligns totals with byDay', () => {
      const rows = [
        makeDailyRow({
          showDate: '2026-12-18',
          revenue: 1_800_000,
          ticketRevenue: 1_400_000,
          concessionRevenue: 350_000,
          retainedRevenue: 50_000,
          ticketsSold: 18,
          seatsSold: 19,
          capacity: 90,
          paidOrders: 10,
          cancelledOrders: 1,
        }),
        makeDailyRow({
          showDate: '2026-12-20',
          revenue: 0,
          ticketsSold: 0,
          seatsSold: 0,
          capacity: 60,
        }),
      ];

      const summary = summarizeDailyRows(rows);
      expect(summary).toEqual({
        revenue: 1_800_000,
        ticketRevenue: 1_400_000,
        concessionRevenue: 350_000,
        retainedRevenue: 50_000,
        ticketsSold: 18,
        seatsSold: 19,
        capacity: 150,
        occupancyRate: 0.1267,
        paidOrders: 10,
        cancelledOrders: 1,
      });

      const byDay = buildOverviewByDay({ from: '2026-12-18', to: '2026-12-20' }, rows);
      expect(byDay).toEqual([
        {
          date: '2026-12-18',
          revenue: 1_800_000,
          ticketsSold: 18,
          capacity: 90,
          occupancyRate: 0.2111,
        },
        {
          date: '2026-12-19',
          revenue: null,
          ticketsSold: null,
          capacity: null,
          occupancyRate: null,
        },
        {
          date: '2026-12-20',
          revenue: 0,
          ticketsSold: 0,
          capacity: 60,
          occupancyRate: 0,
        },
      ]);

      const nonNullDays = byDay.filter((d) => d.revenue !== null);
      expect(nonNullDays.reduce((sum, d) => sum + d.revenue!, 0)).toBe(summary!.revenue);
      expect(nonNullDays.reduce((sum, d) => sum + d.ticketsSold!, 0)).toBe(summary!.ticketsSold);
      expect(nonNullDays.reduce((sum, d) => sum + d.capacity!, 0)).toBe(summary!.capacity);
    });
  });

  describe('businessDateWeekday and classifyTimeSlot', () => {
    it('maps business dates to ISO weekday 1 (Monday) through 7 (Sunday)', () => {
      expect(businessDateWeekday('2026-12-14')).toBe(1);
      expect(businessDateWeekday('2026-12-19')).toBe(6);
      expect(businessDateWeekday('2026-12-20')).toBe(7);
    });

    it('places exact 05:00, 12:00, 17:00 and 21:00 boundaries into the expected slots', () => {
      expect(classifyTimeSlot(4 * 60 + 59)).toBe('night');
      expect(classifyTimeSlot(5 * 60)).toBe('morning');
      expect(classifyTimeSlot(11 * 60 + 59)).toBe('morning');
      expect(classifyTimeSlot(12 * 60)).toBe('afternoon');
      expect(classifyTimeSlot(16 * 60 + 59)).toBe('afternoon');
      expect(classifyTimeSlot(17 * 60)).toBe('evening');
      expect(classifyTimeSlot(20 * 60 + 59)).toBe('evening');
      expect(classifyTimeSlot(21 * 60)).toBe('night');
      expect(classifyTimeSlot(30)).toBe('night');
    });
  });

  describe('breakdown row mappers', () => {
    it('computes occupancyRate for movie, cinema and time-slot items', () => {
      expect(
        toMovieReportItem({
          movieId: 'aa000000-0000-4000-8000-000000000001',
          movieTitle: 'Dune',
          posterUrl: null,
          showtimeCount: 2,
          revenue: 0,
          ticketsSold: 0,
          seatsSold: 0,
          capacity: 80,
        }),
      ).toEqual({
        movieId: 'aa000000-0000-4000-8000-000000000001',
        movieTitle: 'Dune',
        posterUrl: null,
        showtimeCount: 2,
        revenue: 0,
        ticketsSold: 0,
        occupancyRate: 0,
      });

      expect(
        toCinemaReportItem({
          cinemaId: 'cb7f4721-0303-482e-99ff-278113c6955c',
          cinemaName: 'Cinema Q1',
          showtimeCount: 1,
          revenue: 150_000,
          ticketsSold: 1,
          seatsSold: 2,
          capacity: 0,
        }).occupancyRate,
      ).toBeNull();

      expect(
        toTimeSlotReportItem({
          weekday: 6,
          slot: 'evening',
          showtimeCount: 8,
          ticketsSold: 64,
          seatsSold: 62,
          capacity: 100,
        }),
      ).toEqual({
        weekday: 6,
        slot: 'evening',
        showtimeCount: 8,
        ticketsSold: 64,
        occupancyRate: 0.62,
      });
    });
  });
});
