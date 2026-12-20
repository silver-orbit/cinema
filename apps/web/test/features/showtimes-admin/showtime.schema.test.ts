import { describe, expect, it } from 'vitest';
import type { ShowtimeAdmin } from '@/api/generated/model';
import {
  diffShowtime,
  showtimeFormDefaults,
  showtimeFormSchema,
  toVnDate,
  toVnTime,
  vnLocalToIso,
} from '@/features/showtimes-admin/showtime.schema';

const base = {
  cinemaId: 'c1',
  roomId: 'r1',
  movieId: 'm1',
  movieVersionId: 'v1',
  date: '2026-12-20',
  time: '19:30',
  prerollMinutes: 10,
  salesOpen: '',
};

const original: ShowtimeAdmin = {
  id: 's1',
  cinemaId: 'c1',
  roomId: 'r1',
  layoutId: 'l1',
  movieId: 'm1',
  movieVersionId: 'v1',
  status: 'draft',
  phase: 'draft',
  showDate: '2026-12-20',
  startAt: '2026-12-20T19:30:00+07:00',
  prerollMinutes: 10,
  durationMinutes: 140,
  endAt: '2026-12-20T22:00:00+07:00',
  blockedUntil: '2026-12-20T22:15:00+07:00',
  salesOpenAt: null,
  salesCloseAt: '2026-12-20T19:30:00+07:00',
  isOnSale: false,
  publishedAt: null,
  cancelledAt: null,
  cancelReason: null,
  cancelNote: null,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

describe('Vietnam time helpers', () => {
  it('turns a local date+time into ISO with a +07:00 offset', () => {
    expect(vnLocalToIso('2026-12-20', '19:30')).toBe('2026-12-20T19:30:00+07:00');
  });

  it('extracts the VN date and time from an ISO instant', () => {
    expect(toVnDate('2026-12-20T12:30:00Z')).toBe('2026-12-20');
    expect(toVnTime('2026-12-20T12:30:00Z')).toBe('19:30');
    // past midnight UTC → next VN day
    expect(toVnDate('2026-12-20T17:30:00Z')).toBe('2026-12-21');
  });
});

describe('showtimeFormSchema', () => {
  it('accepts a complete form', () => {
    expect(showtimeFormSchema.safeParse(base).success).toBe(true);
  });

  it('rejects a start time not on a 5-minute mark', () => {
    const res = showtimeFormSchema.safeParse({ ...base, time: '19:31' });
    expect(res.success).toBe(false);
  });

  it.each([-1, 31])('rejects preroll %s out of bounds', (prerollMinutes) => {
    expect(showtimeFormSchema.safeParse({ ...base, prerollMinutes }).success).toBe(false);
  });

  it.each(['2026-12-19T25:00', '2026-02-30T09:00', '0000-01-01T09:00'])(
    'rejects an invalid sales opening %s',
    (salesOpen) => {
      const res = showtimeFormSchema.safeParse({ ...base, salesOpen });
      expect(res.success).toBe(false);
    },
  );

  it('rejects a sales opening at or after the start', () => {
    expect(showtimeFormSchema.safeParse({ ...base, salesOpen: '2026-12-20T19:30' }).success).toBe(
      false,
    );
    expect(showtimeFormSchema.safeParse({ ...base, salesOpen: '2026-12-20T19:25' }).success).toBe(
      true,
    );
  });
});

describe('diffShowtime', () => {
  it('produces an empty patch when nothing changed', () => {
    const values = showtimeFormSchema.parse(base);
    expect(diffShowtime(original, values)).toEqual({});
  });

  it('treats an unchanged start as equal across offset formats', () => {
    const withZ = { ...original, startAt: '2026-12-20T12:30:00.000Z' };
    const values = showtimeFormSchema.parse(base);
    expect(diffShowtime(withZ, values)).toEqual({});
    const changed = showtimeFormSchema.parse({ ...base, time: '20:00' });
    expect(diffShowtime(withZ, changed)).toEqual({ startAt: '2026-12-20T20:00:00+07:00' });
  });

  it('only sends changed fields', () => {
    const values = showtimeFormSchema.parse({ ...base, time: '20:00', prerollMinutes: 15 });
    expect(diffShowtime(original, values)).toEqual({
      startAt: '2026-12-20T20:00:00+07:00',
      prerollMinutes: 15,
    });
  });

  it('sends null when the sales opening is cleared', () => {
    const withOpen = { ...original, salesOpenAt: '2026-12-17T05:00:00+07:00' };
    const values = showtimeFormSchema.parse(base);
    expect(diffShowtime(withOpen, values)).toEqual({ salesOpenAt: null });
  });

  it('sends the sales opening when newly set', () => {
    const values = showtimeFormSchema.parse({ ...base, salesOpen: '2026-12-18T09:00' });
    expect(diffShowtime(original, values)).toEqual({
      salesOpenAt: '2026-12-18T09:00:00+07:00',
    });
  });
});

describe('showtimeFormDefaults', () => {
  it('prefills edit mode from the screening', () => {
    expect(showtimeFormDefaults(original)).toMatchObject({
      date: '2026-12-20',
      time: '19:30',
      prerollMinutes: 10,
      salesOpen: '',
      cinemaId: 'c1',
      roomId: 'r1',
      movieId: 'm1',
      movieVersionId: 'v1',
    });
  });

  it('prefills the locked cinema for a new screening', () => {
    expect(showtimeFormDefaults(undefined, 'c1').cinemaId).toBe('c1');
    expect(showtimeFormDefaults().cinemaId).toBe('');
  });
});
