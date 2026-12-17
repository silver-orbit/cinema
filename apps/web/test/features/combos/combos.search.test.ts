import { describe, expect, it } from 'vitest';
import { ListCombosStatus } from '@/api/generated/model';
import {
  DEFAULT_COMBO_SORT,
  PAGE_SIZE,
  parseCombosParams,
  serializeCombosParams,
  toListCombosParams,
} from '@/features/combos/combos.search';

describe('combos.search', () => {
  it('parses defaults when params are empty or invalid', () => {
    expect(parseCombosParams(new URLSearchParams('page=-1&status=bogus&sort=unknown'))).toEqual({
      q: undefined,
      status: undefined,
      page: 1,
      sort: DEFAULT_COMBO_SORT,
    });
  });

  it('parses q, status, page and sort and serializes cleanly', () => {
    const query = parseCombosParams(
      new URLSearchParams('q=  Popcorn  &status=inactive&page=2&sort=price'),
    );
    expect(query).toEqual({
      q: 'Popcorn',
      status: ListCombosStatus.inactive,
      page: 2,
      sort: { id: 'price', desc: false },
    });

    expect(toListCombosParams(query)).toEqual({
      page: 2,
      limit: PAGE_SIZE,
      q: 'Popcorn',
      status: ListCombosStatus.inactive,
      sort: ['price:asc'],
    });

    expect(serializeCombosParams(query).toString()).toBe(
      'q=Popcorn&status=inactive&page=2&sort=price',
    );
  });
});
