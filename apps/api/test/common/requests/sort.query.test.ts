import { describe, expect, it } from 'vitest';
import { sortQuerySchema, toOrderBy } from '@/common/requests';

const sort = sortQuerySchema(['name', 'createdAt'], ['name:asc']);

describe('sortQuerySchema', () => {
  it('uses the fallback when missing', () => {
    expect(sort.parse(undefined)).toEqual(['name:asc']);
  });

  it('accepts one value or several', () => {
    expect(sort.parse('createdAt:desc')).toEqual(['createdAt:desc']);
    expect(sort.parse(['createdAt:desc', 'name:asc'])).toEqual(['createdAt:desc', 'name:asc']);
  });

  it('rejects unknown fields and directions', () => {
    expect(sort.safeParse('password:asc').success).toBe(false);
    expect(sort.safeParse('name:up').success).toBe(false);
    expect(sort.safeParse('name').success).toBe(false);
  });
});

describe('toOrderBy', () => {
  it('maps fields to columns in order', () => {
    expect(
      toOrderBy(['createdAt:desc', 'name:asc'], { name: 'name', createdAt: 'created_at' }),
    ).toEqual([
      { column: 'created_at', order: 'desc' },
      { column: 'name', order: 'asc' },
    ]);
  });
});
