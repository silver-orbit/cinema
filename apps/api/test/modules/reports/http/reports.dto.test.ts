import { reportQuerySchema } from '@/modules/reports/http/reports.dto';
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
