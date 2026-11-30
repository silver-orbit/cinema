import { describe, expect, it } from 'vitest';
import { PaginatedResponse, SuccessResponse } from '../src';

describe('responses', () => {
  it('wraps a single item', () => {
    expect(SuccessResponse.of({ id: 1 })).toMatchObject({
      success: true,
      data: { id: 1 },
      message: 'OK',
    });
  });

  it('builds pagination meta from a page', () => {
    const res = PaginatedResponse.of({ items: ['a'], page: 2, limit: 20, total: 41 });

    expect(res.data).toEqual(['a']);
    expect(res.meta).toEqual({
      total: 41,
      page: 2,
      limit: 20,
      totalPages: 3,
      hasNextPage: true,
      hasPreviousPage: true,
    });
  });
});
