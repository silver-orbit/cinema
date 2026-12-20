import { describe, expect, it } from 'vitest';
import {
  defaultRange,
  parseShowtimesParams,
  serializeShowtimesParams,
  toListShowtimesParams,
} from '@/features/showtimes-admin/showtimes-admin.search';

const TODAY = '2026-12-19';

const p = (s: string) => new URLSearchParams(s);

describe('parseShowtimesParams', () => {
  it('defaults to the business week starting today', () => {
    const q = parseShowtimesParams(p(''), TODAY);
    expect(q).toMatchObject({ from: '2026-12-19', to: '2026-12-25', page: 1 });
    expect(q.clamped).toBe(false);
    expect(q.cinemaId).toBeUndefined();
    expect(q.roomId).toBeUndefined();
    expect(q.status).toBeUndefined();
  });

  it('drops invalid dates and unknown statuses', () => {
    const q = parseShowtimesParams(p('from=nope&to=2026-13-40&status=archived'), TODAY);
    expect(q.from).toBe(TODAY);
    expect(q.to).toBe('2026-12-25');
    expect(q.status).toBeUndefined();
  });

  it('clamps to >= from', () => {
    const q = parseShowtimesParams(p('from=2026-12-10&to=2026-12-05'), TODAY);
    expect(q.to).toBe('2026-12-10');
    expect(q.clamped).toBe('order');
  });

  it('clamps to at most 31 days from `from`', () => {
    const q = parseShowtimesParams(p('from=2026-12-01&to=2027-01-15'), TODAY);
    expect(q.to).toBe('2026-12-31');
    expect(q.clamped).toBe('range');
  });

  it('keeps a valid 31-day window unclamped', () => {
    const q = parseShowtimesParams(p('from=2026-12-01&to=2026-12-31'), TODAY);
    expect(q.to).toBe('2026-12-31');
    expect(q.clamped).toBe(false);
  });

  it('drops roomId when there is no cinemaId', () => {
    const rid = '11111111-1111-4111-8111-111111111111';
    expect(parseShowtimesParams(p(`roomId=${rid}`), TODAY).roomId).toBeUndefined();
    const cid = '22222222-2222-4222-8222-222222222222';
    expect(parseShowtimesParams(p(`cinemaId=${cid}&roomId=${rid}`), TODAY).roomId).toBe(rid);
  });

  it('rejects non-uuid cinemaId and bad page numbers', () => {
    const q = parseShowtimesParams(p('cinemaId=abc&page=-2'), TODAY);
    expect(q.cinemaId).toBeUndefined();
    expect(q.page).toBe(1);
  });

  it('drops non-calendar dates like 2026-02-30', () => {
    const q = parseShowtimesParams(p('from=2026-02-30&to=2026-02-29'), TODAY);
    expect(q.from).toBe(TODAY);
    expect(q.to).toBe('2026-12-25');
  });

  describe('with a locked cinema (manager/staff)', () => {
    const LOCKED = '22222222-2222-4222-8222-222222222222';
    const RID = '11111111-1111-4111-8111-111111111111';
    const OTHER = '99999999-9999-4999-8999-999999999999';

    it('keeps roomId without a cinemaId and never exposes cinemaId', () => {
      const q = parseShowtimesParams(p(`roomId=${RID}`), TODAY, LOCKED);
      expect(q.cinemaId).toBeUndefined();
      expect(q.roomId).toBe(RID);
    });

    it('keeps roomId when the URL cinemaId matches the locked cinema (case-insensitive)', () => {
      const q = parseShowtimesParams(
        p(`cinemaId=${LOCKED.toUpperCase()}&roomId=${RID}`),
        TODAY,
        LOCKED,
      );
      expect(q.cinemaId).toBeUndefined();
      expect(q.roomId).toBe(RID);
    });

    it('drops roomId when the URL cinemaId is a different cinema', () => {
      const q = parseShowtimesParams(p(`cinemaId=${OTHER}&roomId=${RID}`), TODAY, LOCKED);
      expect(q.cinemaId).toBeUndefined();
      expect(q.roomId).toBeUndefined();
    });
  });
});

describe('serializeShowtimesParams', () => {
  it('omits default values and round-trips the rest', () => {
    const defaults = parseShowtimesParams(p(''), TODAY);
    expect(serializeShowtimesParams(defaults, TODAY).toString()).toBe('');

    const cid = '22222222-2222-4222-8222-222222222222';
    const rid = '11111111-1111-4111-8111-111111111111';
    const q = parseShowtimesParams(
      p(`from=2026-12-20&to=2026-12-21&cinemaId=${cid}&roomId=${rid}&status=draft&page=2`),
      TODAY,
    );
    const out = serializeShowtimesParams(q, TODAY);
    expect(out.get('from')).toBe('2026-12-20');
    expect(out.get('to')).toBe('2026-12-21');
    expect(out.get('cinemaId')).toBe(cid);
    expect(out.get('roomId')).toBe(rid);
    expect(out.get('status')).toBe('draft');
    expect(out.get('page')).toBe('2');
    expect(parseShowtimesParams(out, TODAY)).toMatchObject({
      from: '2026-12-20',
      to: '2026-12-21',
      cinemaId: cid,
      roomId: rid,
      status: 'draft',
      page: 2,
    });
  });
});

describe('toListShowtimesParams', () => {
  it('maps to the API contract', () => {
    const cid = '22222222-2222-4222-8222-222222222222';
    const q = parseShowtimesParams(p(`cinemaId=${cid}&status=published`), TODAY);
    expect(toListShowtimesParams(q)).toEqual({
      page: 1,
      limit: 20,
      from: TODAY,
      to: '2026-12-25',
      cinemaId: cid,
      roomId: undefined,
      status: 'published',
    });
  });
});

describe('defaultRange', () => {
  it('returns today plus six days', () => {
    expect(defaultRange('2026-12-19')).toEqual({ from: '2026-12-19', to: '2026-12-25' });
  });
});
