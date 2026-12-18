import { describe, expect, it } from 'vitest';
import type { SeatType } from '@/api/generated/model';
import { diffSeatType, seatTypeFormSchema } from '@/features/seat-types/seat-type.schema';

const base = { code: 'VIP', name: 'VIP seat', width: 2, maxOccupancy: 2 };

describe('seatTypeFormSchema', () => {
  it('trims and uppercases the code', () => {
    const result = seatTypeFormSchema.safeParse({ ...base, code: '  vip_x ' });
    expect(result.success).toBe(true);
    expect(result.data?.code).toBe('VIP_X');
  });

  it.each(['', '1ABC', '_ABC', 'A-B', 'a'.repeat(33)])('rejects code %s', (code) => {
    expect(seatTypeFormSchema.safeParse({ ...base, code }).success).toBe(false);
  });

  it('trims the name and bounds it to 100 chars', () => {
    const ok = seatTypeFormSchema.safeParse({ ...base, name: '  VIP seat  ' });
    expect(ok.success).toBe(true);
    expect(ok.data?.name).toBe('VIP seat');
    expect(seatTypeFormSchema.safeParse({ ...base, name: '   ' }).success).toBe(false);
    expect(seatTypeFormSchema.safeParse({ ...base, name: 'a'.repeat(101) }).success).toBe(false);
  });

  it.each([0, 5, 1.5])('rejects dimension %s', (n) => {
    expect(seatTypeFormSchema.safeParse({ ...base, width: n }).success).toBe(false);
    expect(seatTypeFormSchema.safeParse({ ...base, maxOccupancy: n }).success).toBe(false);
  });
});

describe('diffSeatType', () => {
  const original: SeatType = {
    code: 'VIP',
    name: 'VIP seat',
    width: 2,
    maxOccupancy: 2,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };

  it('returns an empty patch when nothing changed', () => {
    expect(diffSeatType(original, base)).toEqual({});
  });

  it('only sends changed fields', () => {
    expect(diffSeatType(original, { ...base, name: 'VIP luxe', width: 3 })).toEqual({
      name: 'VIP luxe',
      width: 3,
    });
    expect(diffSeatType(original, { ...base, maxOccupancy: 4 })).toEqual({ maxOccupancy: 4 });
  });
});
