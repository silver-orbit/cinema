import { describe, expect, it } from 'vitest';
import { ListConcessionsStatus, ListConcessionsType } from '@/api/generated/model';
import {
  DEFAULT_CONCESSION_SORT,
  PAGE_SIZE,
  parseConcessionsParams,
  serializeConcessionsParams,
  toListConcessionsParams,
} from '@/features/concessions/concessions.search';

describe('concessions.search', () => {
  it('parses defaults when params are empty or invalid', () => {
    expect(
      parseConcessionsParams(new URLSearchParams('page=-1&type=snack&status=bogus&sort=unknown')),
    ).toEqual({
      q: undefined,
      type: undefined,
      status: undefined,
      page: 1,
      sort: DEFAULT_CONCESSION_SORT,
    });
  });

  it('parses q, type, status, page and sort and serializes cleanly', () => {
    const query = parseConcessionsParams(
      new URLSearchParams('q=  Popcorn  &type=food&status=inactive&page=2&sort=price'),
    );
    expect(query).toEqual({
      q: 'Popcorn',
      type: ListConcessionsType.food,
      status: ListConcessionsStatus.inactive,
      page: 2,
      sort: { id: 'price', desc: false },
    });

    expect(toListConcessionsParams(query)).toEqual({
      page: 2,
      limit: PAGE_SIZE,
      q: 'Popcorn',
      type: ListConcessionsType.food,
      status: ListConcessionsStatus.inactive,
      sort: ['price:asc'],
    });

    expect(serializeConcessionsParams(query).toString()).toBe(
      'q=Popcorn&type=food&status=inactive&page=2&sort=price',
    );
  });
});
