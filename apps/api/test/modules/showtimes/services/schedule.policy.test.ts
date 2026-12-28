import {
  businessMinute,
  checkSalesOpenAt,
  defaultSalesOpenAt,
  isOnSale,
  isPublicShowtime,
  scheduleTimes,
  scheduleConflicts,
  screeningPhase,
} from '@/modules/showtimes/services/schedule.policy';
import { describe, expect, it } from 'vitest';

const start = new Date('2026-12-20T23:55:00+07:00');
const now = new Date('2026-12-01T12:00:00Z');
describe('schedule policy', () => {
  it('keeps the exact duration over midnight and reserves cleanup', () => {
    expect(scheduleTimes(start, 91, now)).toMatchObject({
      prerollMinutes: 10,
      endAt: new Date('2026-12-21T01:36:00+07:00'),
      blockedUntil: new Date('2026-12-21T01:51:00+07:00'),
      salesCloseAt: new Date('2026-12-21T00:10:00+07:00'),
    });
  });
  it('closes sales by the end even for a short screening', () => {
    const times = scheduleTimes(start, 5, now, 0);
    expect(times.salesCloseAt).toEqual(times.endAt);
  });
  it('requires future five-minute slots and a valid opening time', () => {
    expect(() => scheduleTimes(start, 90, start)).toThrow();
    expect(() => scheduleTimes(new Date(+start + 1), 90, now)).toThrow();
    expect(() => checkSalesOpenAt(start, start)).toThrow();
    expect(() => scheduleTimes(start, 90, now, 31)).toThrow();
  });
  it('uses local business dates across year boundaries', () => {
    expect(defaultSalesOpenAt('2027-01-01').toISOString()).toBe('2026-12-28T22:00:00.000Z');
  });
  it('lists published screenings before opening and hides them at closing', () => {
    const show = { status: 'published', salesOpenAt: now, salesCloseAt: start } as const;
    expect(isPublicShowtime(show, new Date(+now - 1))).toBe(true);
    expect(isPublicShowtime(show, now)).toBe(true);
    expect(isPublicShowtime(show, new Date(+start - 1))).toBe(true);
    expect(isPublicShowtime(show, start)).toBe(false);
    expect(isPublicShowtime({ ...show, status: 'draft' }, now)).toBe(false);
    expect(isPublicShowtime({ ...show, status: 'cancelled' }, now)).toBe(false);
  });
  it('requires publication and a half-open sales window', () => {
    const show = { status: 'published', salesOpenAt: now, salesCloseAt: start } as const;
    expect(isOnSale(show, new Date(+now - 1))).toBe(false);
    expect(isOnSale(show, now)).toBe(true);
    expect(isOnSale(show, start)).toBe(false);
    expect(isOnSale({ ...show, status: 'cancelled' }, now)).toBe(false);
    expect(isOnSale({ ...show, status: 'draft' }, now)).toBe(false);
  });
});

it('keeps sales open during the grace period even though the screening has started', () => {
  const show = { ...scheduleTimes(start, 90, now), status: 'published', salesOpenAt: now } as const;
  expect(screeningPhase(show, now)).toBe('scheduled');
  expect(screeningPhase(show, start)).toBe('started');
  expect(isOnSale(show, start)).toBe(true);
  expect(screeningPhase(show, show.endAt)).toBe('completed');
});

it.each([
  ['05:00', false, 0],
  ['06:30', false, 90],
  ['23:00', false, 1080],
  ['00:30', false, 1170],
  ['04:59', false, 1439],
  ['05:00', true, 1440],
  ['02:00', true, 1260],
])('counts %s (end=%s) as minute %i of the business day', (time, end, minute) => {
  expect(businessMinute(time, end)).toBe(minute);
});

describe('batch scheduling', () => {
  const draft = {
    cinemaId: 'A',
    roomId: 'R1',
    movieVersionId: 'V1',
    ...scheduleTimes(start, 90, now),
  };
  it('prioritizes room conflicts on both rows over a saved duplicate start', () => {
    const result = scheduleConflicts([draft, draft], new Map([[0, false]]));
    expect([...result.values()].map((e) => e.code)).toEqual([
      'SHOWTIME.SCHEDULE_CONFLICT',
      'SHOWTIME.SCHEDULE_CONFLICT',
    ]);
  });
  it('accepts touching intervals and simultaneous starts for distinct versions or cinemas', () => {
    const next = { ...draft, ...scheduleTimes(draft.blockedUntil, 90, now) };
    expect(
      scheduleConflicts(
        [
          draft,
          next,
          { ...draft, roomId: 'R2', movieVersionId: 'V2' },
          { ...draft, roomId: 'R3', cinemaId: 'B' },
        ],
        new Map(),
      ).size,
    ).toBe(0);
  });
});
