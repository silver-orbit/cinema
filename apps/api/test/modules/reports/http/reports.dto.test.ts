import {
  concessionReportQuerySchema,
  movieReportQuerySchema,
  reportQuerySchema,
} from '@/modules/reports/http/reports.dto';
import { describe, expect, it } from 'vitest';

describe('reportQuerySchema', () => {
  it('accepts an empty query and lowercases UUID filters', () => {
    expect(reportQuerySchema.parse({})).toEqual({});
    expect(
      reportQuerySchema.parse({
        cinemaId: 'CB7F4721-0303-482E-99FF-278113C6955C',
        movieId: 'AA000000-0000-4000-8000-000000000001',
      }),
    ).toEqual({
      cinemaId: 'cb7f4721-0303-482e-99ff-278113c6955c',
      movieId: 'aa000000-0000-4000-8000-000000000001',
    });
  });

  it('accepts 31 inclusive days and rejects 32 days or reversed bounds', () => {
    expect(reportQuerySchema.safeParse({ from: '2026-12-01', to: '2026-12-31' }).success).toBe(
      true,
    );
    expect(reportQuerySchema.safeParse({ from: '2026-11-30', to: '2026-12-31' }).success).toBe(
      false,
    );
    expect(reportQuerySchema.safeParse({ from: '2026-12-10', to: '2026-12-09' }).success).toBe(
      false,
    );
  });

  it('rejects dates that are not on the calendar', () => {
    expect(reportQuerySchema.safeParse({ from: '2026-02-30', to: '2026-03-01' }).success).toBe(
      false,
    );
  });

  it('requires from and to to be sent together', () => {
    expect(reportQuerySchema.safeParse({ from: '2026-12-01' }).success).toBe(false);
    expect(reportQuerySchema.safeParse({ to: '2026-12-07' }).success).toBe(false);
  });
});

describe('movieReportQuerySchema', () => {
  it('applies default sort, page and limit and coerces numeric strings', () => {
    expect(movieReportQuerySchema.parse({})).toEqual({
      sort: 'revenue',
      page: 1,
      limit: 20,
    });
    expect(
      movieReportQuerySchema.parse({
        sort: 'occupancyRate',
        page: '2',
        limit: '100',
        from: '2026-12-01',
        to: '2026-12-31',
      }),
    ).toEqual({
      sort: 'occupancyRate',
      page: 2,
      limit: 100,
      from: '2026-12-01',
      to: '2026-12-31',
    });
  });

  it('rejects unknown sort fields, out-of-range limits and invalid date ranges', () => {
    expect(movieReportQuerySchema.safeParse({ sort: 'movieTitle' }).success).toBe(false);
    expect(movieReportQuerySchema.safeParse({ page: 0 }).success).toBe(false);
    expect(movieReportQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(movieReportQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(movieReportQuerySchema.safeParse({ from: '2026-12-01' }).success).toBe(false);
    expect(movieReportQuerySchema.safeParse({ from: '2026-11-30', to: '2026-12-31' }).success).toBe(
      false,
    );
  });
});

describe('concessionReportQuerySchema', () => {
  it('defaults limit to 10 and caps limit at 50', () => {
    expect(concessionReportQuerySchema.parse({})).toEqual({ limit: 10 });
    expect(concessionReportQuerySchema.parse({ limit: '50' })).toEqual({ limit: 50 });
    expect(concessionReportQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(concessionReportQuerySchema.safeParse({ limit: 51 }).success).toBe(false);
    expect(
      concessionReportQuerySchema.safeParse({ from: '2026-12-10', to: '2026-12-09' }).success,
    ).toBe(false);
  });
});
