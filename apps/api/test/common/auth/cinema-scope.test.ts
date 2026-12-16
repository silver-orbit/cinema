import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { scopeToCinema, inCinemaScope } from '@/common/auth';

describe('cinema scope', () => {
  it('allows only admins to omit the filter and fails closed on missing scope', () => {
    const auth = { userId: randomUUID(), sessionId: randomUUID() };
    const cinemaId = randomUUID();
    expect(scopeToCinema({ ...auth, role: 'admin' })).toBeUndefined();
    expect(inCinemaScope({ ...auth, role: 'admin' }, cinemaId)).toBe(true);
    expect(() => scopeToCinema({ ...auth, role: 'customer' })).toThrow();
    for (const role of ['staff', 'manager'] as const) {
      expect(() => scopeToCinema({ ...auth, role })).toThrow();
      expect(scopeToCinema({ ...auth, role, cinemaId })).toBe(cinemaId);
      expect(inCinemaScope({ ...auth, role, cinemaId }, randomUUID())).toBe(false);
    }
  });
});
