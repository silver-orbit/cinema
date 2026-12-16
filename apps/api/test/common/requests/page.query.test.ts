import { describe, expect, it } from 'vitest';
import { pageQuerySchema, toOffset } from '@/common/requests';

describe('pageQuerySchema', () => {
  it('applies defaults and coerces strings', () => {
    expect(pageQuerySchema.parse({})).toEqual({ page: 1, limit: 20 });
    expect(pageQuerySchema.parse({ page: '3', limit: '50' })).toEqual({ page: 3, limit: 50 });
  });

  it('rejects out of range values', () => {
    expect(pageQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(pageQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
  });

  it('computes offset', () => {
    expect(toOffset({ page: 3, limit: 20 })).toEqual({ limit: 20, offset: 40 });
  });
});
