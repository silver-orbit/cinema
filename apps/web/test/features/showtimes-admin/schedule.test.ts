import { describe, expect, it } from 'vitest';
import {
  allPages,
  conflict,
  monday,
  requestFor,
  rowErrors,
  slot,
  validateBatch,
} from '@/features/showtimes-admin/schedule';
import { makeSchedule } from './showtimes-admin.mocks';

const a = makeSchedule();
const b = makeSchedule({ id: '55555555-5555-4555-8555-555555555555', roomId: 'room-2' });
describe('Weekly schedule', () => {
  it('starts Monday at 05:00 in Vietnam and snaps to five minutes', () => {
    expect(monday('2027-01-10')).toBe('2027-01-04');
    expect(slot('2027-01-04', 0.001)).toBe('2027-01-03T22:00:00.000Z');
    expect(slot('2027-01-04', 1)).toBe('2027-01-04T21:55:00.000Z');
  });
  it('loads every page and rejects missing or repeated rows', async () => {
    const load = (page: number) =>
      Promise.resolve({ data: page === 1 ? [a] : [b], meta: { page, totalPages: 2, total: 2 } });
    expect(await allPages(load)).toEqual([a, b]);
    await expect(
      allPages(async (page) => ({ ...(await load(page)), data: [a] })),
    ).rejects.toThrow();
    await expect(allPages(async (page) => ({ ...(await load(page)), data: [] }))).rejects.toThrow();
  });
  it('checks cleanup separately from duplicate version starts and ignores cancelled slots', () => {
    expect(conflict(b, [a], 0)).toMatch(/version/);
    expect(conflict(b, [{ ...a, status: 'cancelled' }], 0)).toBeUndefined();
    const next = { ...b, roomId: a.roomId, startAt: a.endAt };
    expect(conflict(next, [a], 0)).toMatch(/cleanup/);
    expect(conflict({ ...next, startAt: a.blockedUntil }, [a], 0)).toBeUndefined();
    expect(validateBatch('create', [a, b], [], 0).size).toBe(2);
  });
  it('does not silently skip incompatible rows or delete published screenings', () => {
    const published = makeSchedule({ ...b, status: 'published', phase: 'scheduled' });
    expect([...validateBatch('publish', [a, published], [], 0).keys()]).toEqual([b.id]);
    expect([...validateBatch('delete', [a, published], [], Infinity).keys()]).toEqual([b.id]);
    expect([...validateBatch('cancel', [a, published], [], 0).keys()]).toEqual([a.id]);
    expect(validateBatch('cancel', [published], [], Infinity).size).toBe(1);
    expect(validateBatch('publish', [a], [], Infinity).size).toBe(1);
  });
  it('rejects duplicate IDs, empty requests and over 100 rows instead of splitting', () => {
    for (const rows of [
      [],
      [a, a],
      Array.from({ length: 101 }, () => ({ ...a, id: crypto.randomUUID() })),
    ])
      expect(() => requestFor('publish', rows, '', '')).toThrow();
    expect(() => requestFor('cancel', [a], '  ', '')).toThrow();
  });
  it('builds bulk request payloads for all four actions', () => {
    expect(requestFor('create', [b, a], '', '').body).toEqual({
      items: [b, a].map(({ roomId, movieVersionId, startAt, prerollMinutes, salesOpenAt }) => ({
        roomId,
        movieVersionId,
        startAt,
        prerollMinutes,
        salesOpenAt,
      })),
    });
    expect(requestFor('cancel', [b, a], ' Maintenance ', '').body).toEqual({
      ids: [b.id, a.id],
      reason: 'Maintenance',
      note: null,
    });
    expect(requestFor('publish', [b, a], '', '').body).toEqual({ ids: [b.id, a.id] });
    expect(requestFor('delete', [b, a], '', '').body).toEqual({ ids: [b.id, a.id] });
  });
  it('maps server error details by original submission order and resourceId', () => {
    const submitted = [b, a];
    expect(
      rowErrors([{ field: 'items.1.startAt', message: 'Conflict' }], submitted).get(a.id),
    ).toBe('Conflict');
    expect(
      rowErrors(
        [
          { field: 'ids.0', resourceId: b.id, message: 'Seats are held' },
          { field: 'ids.1', resourceId: a.id, message: 'Missing price' },
        ],
        submitted,
      ),
    ).toEqual(
      new Map([
        [b.id, 'Seats are held'],
        [a.id, 'Missing price'],
      ]),
    );
  });
});
