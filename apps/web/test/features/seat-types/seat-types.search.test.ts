import { describe, expect, it } from 'vitest';
import {
  PAGE_SIZE,
  parseSeatTypesParams,
  serializeSeatTypesParams,
  toListSeatTypesParams,
} from '@/features/seat-types/seat-types.search';

describe('parseSeatTypesParams', () => {
  it('returns defaults for empty params', () => {
    expect(parseSeatTypesParams(new URLSearchParams())).toEqual({
      q: undefined,
      page: 1,
      width: undefined,
      maxOccupancy: undefined,
      sort: { id: 'code', desc: false },
    });
  });

  it('parses every field', () => {
    const parsed = parseSeatTypesParams(
      new URLSearchParams('q= vip &page=3&width=2&maxOccupancy=4&sort=-name'),
    );
    expect(parsed).toEqual({
      q: 'vip',
      page: 3,
      width: 2,
      maxOccupancy: 4,
      sort: { id: 'name', desc: true },
    });
  });

  it.each(['0', '-2', 'abc', '1.5'])('falls back to page 1 for %s', (page) => {
    expect(parseSeatTypesParams(new URLSearchParams(`page=${page}`)).page).toBe(1);
  });

  it.each(['0', '5', 'abc'])('drops out-of-range width %s', (width) => {
    expect(parseSeatTypesParams(new URLSearchParams(`width=${width}`)).width).toBeUndefined();
  });

  it.each(['bogus', '-bogus'])('falls back to code:asc for unknown sort %s', (sort) => {
    expect(parseSeatTypesParams(new URLSearchParams(`sort=${sort}`)).sort).toEqual({
      id: 'code',
      desc: false,
    });
  });
});

describe('serializeSeatTypesParams', () => {
  it('omits defaults', () => {
    expect(
      serializeSeatTypesParams({
        page: 1,
        sort: { id: 'code', desc: false },
      }).toString(),
    ).toBe('');
  });

  it('round-trips with parse', () => {
    const query = {
      q: 'vip',
      page: 2,
      width: 3,
      maxOccupancy: 1,
      sort: { id: 'createdAt', desc: true } as const,
    };
    expect(parseSeatTypesParams(serializeSeatTypesParams(query))).toEqual(query);
  });
});

describe('toListSeatTypesParams', () => {
  it('maps to API params', () => {
    expect(
      toListSeatTypesParams({
        q: 'vip',
        page: 2,
        width: 2,
        maxOccupancy: 4,
        sort: { id: 'name', desc: true },
      }),
    ).toEqual({
      page: 2,
      limit: PAGE_SIZE,
      q: 'vip',
      width: 2,
      maxOccupancy: 4,
      sort: ['name:desc'],
    });
  });
});
