import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/client';
import {
  buildCreatePayload,
  errorResourceIds,
  isOrderError,
  payloadHash,
  resolveIdempotencyKey,
} from '@/features/order-wizard/order-wizard.submit';

const SHOWTIME_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SEAT_A = '00000000-0000-4000-8000-000000000001';
const SEAT_B = '00000000-0000-4000-8000-000000000002';
const CONC_A = '00000000-0000-4000-8000-0000000000a1';
const CONC_B = '00000000-0000-4000-8000-0000000000b1';
const contact = { name: '  Demo User ', email: 'USER@EXAMPLE.COM' };

describe('order-wizard.submit', () => {
  it('parses and normalises the payload (email trimmed + lowercased)', () => {
    const payload = buildCreatePayload({
      showtimeId: SHOWTIME_ID,
      seatIds: [SEAT_B, SEAT_A],
      concessions: [{ concessionId: CONC_B, quantity: 2 }],
      contact,
    });
    expect(payload.contact.email).toBe('user@example.com');
    expect(payload.contact.name).toBe('Demo User');
    expect(payload.seatIds).toEqual([SEAT_A, SEAT_B]);
  });

  it('produces a stable hash regardless of input ordering', () => {
    const first = buildCreatePayload({
      showtimeId: SHOWTIME_ID,
      seatIds: [SEAT_B, SEAT_A],
      concessions: [
        { concessionId: CONC_B, quantity: 1 },
        { concessionId: CONC_A, quantity: 3 },
      ],
      contact,
    });
    const second = buildCreatePayload({
      showtimeId: SHOWTIME_ID,
      seatIds: [SEAT_A, SEAT_B],
      concessions: [
        { concessionId: CONC_A, quantity: 3 },
        { concessionId: CONC_B, quantity: 1 },
      ],
      contact: { name: 'Demo User', email: 'user@example.com' },
    });
    expect(payloadHash(first)).toBe(payloadHash(second));
  });

  it('hash changes when the selection changes', () => {
    const base = buildCreatePayload({
      showtimeId: SHOWTIME_ID,
      seatIds: [SEAT_A],
      concessions: [],
      contact,
    });
    const changed = buildCreatePayload({
      showtimeId: SHOWTIME_ID,
      seatIds: [SEAT_A, SEAT_B],
      concessions: [],
      contact,
    });
    expect(payloadHash(base)).not.toBe(payloadHash(changed));
  });

  it('reuses the stored key for the same payload and mints a new one when it changes', () => {
    const payload = buildCreatePayload({
      showtimeId: SHOWTIME_ID,
      seatIds: [SEAT_A],
      concessions: [],
      contact,
    });
    const hash = payloadHash(payload);
    const stored = { key: crypto.randomUUID(), payloadHash: hash };
    expect(resolveIdempotencyKey(stored, hash)).toEqual({ key: stored.key, reused: true });
    const fresh = resolveIdempotencyKey(stored, `${hash}-different`);
    expect(fresh.reused).toBe(false);
    expect(fresh.key).not.toBe(stored.key);
    expect(resolveIdempotencyKey(undefined, hash).reused).toBe(false);
  });

  it('extracts resourceIds, optionally filtered by field', () => {
    const error = new ApiError(409, 'ORDER.SEAT_UNAVAILABLE', 'nope', [
      { field: 'seatIds', resourceId: SEAT_A, message: 'Seat unavailable' },
      { field: 'concessions', resourceId: CONC_A, message: 'Product unavailable' },
    ]);
    expect(errorResourceIds(error)).toEqual([SEAT_A, CONC_A]);
    expect(errorResourceIds(error, 'seatIds')).toEqual([SEAT_A]);
    expect(errorResourceIds(new Error('x'))).toEqual([]);
  });

  it('classifies order errors by code', () => {
    expect(isOrderError(new ApiError(409, 'ORDER.ALREADY_OPEN', 'x'), 'ORDER.ALREADY_OPEN')).toBe(
      true,
    );
    expect(isOrderError(new ApiError(409, 'ORDER.EXPIRED', 'x'), 'ORDER.ALREADY_OPEN')).toBe(false);
    expect(isOrderError(new Error('x'), 'ORDER.EXPIRED')).toBe(false);
  });
});
