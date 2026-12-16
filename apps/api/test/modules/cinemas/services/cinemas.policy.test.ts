import { describe, expect, it } from 'vitest';
import { CINEMA_ERROR_CODE } from '@/modules/cinemas/cinemas.errors';
import type { CinemaStatus } from '@/modules/cinemas/model/cinemas.model';
import {
  assertCinemaTransition,
  canTransitionCinemaStatus,
  requiresShowtimeCheck,
} from '@/modules/cinemas/services/cinemas.policy';

describe('cinemas.policy', () => {
  it.each<[CinemaStatus, CinemaStatus]>([
    ['draft', 'active'],
    ['active', 'inactive'],
    ['inactive', 'active'],
    ['inactive', 'closed'],
  ])('allows transition %s → %s', (from, to) => {
    expect(canTransitionCinemaStatus(from, to)).toBe(true);
    expect(() => assertCinemaTransition(from, to)).not.toThrow();
  });

  it.each<[CinemaStatus, CinemaStatus]>([
    ['draft', 'inactive'],
    ['draft', 'closed'],
    ['active', 'draft'],
    ['active', 'closed'],
    ['inactive', 'draft'],
  ])('rejects invalid transition %s → %s with CINEMA.INVALID_STATUS_TRANSITION', (from, to) => {
    expect(canTransitionCinemaStatus(from, to)).toBe(false);
    expect(() => assertCinemaTransition(from, to)).toThrowError(
      expect.objectContaining({ code: CINEMA_ERROR_CODE.INVALID_STATUS_TRANSITION }),
    );
  });

  it.each<CinemaStatus>(['draft', 'active', 'inactive', 'closed'])(
    'treats closed as terminal when transitioning closed → %s',
    (to) => {
      expect(canTransitionCinemaStatus('closed', to)).toBe(false);
      expect(() => assertCinemaTransition('closed', to)).toThrowError(
        expect.objectContaining({ code: CINEMA_ERROR_CODE.CLOSED }),
      );
    },
  );

  it('requires showtime check only when moving into inactive or closed', () => {
    expect(requiresShowtimeCheck('active', 'inactive')).toBe(true);
    expect(requiresShowtimeCheck('active', 'closed')).toBe(true);
    expect(requiresShowtimeCheck('inactive', 'closed')).toBe(true);

    expect(requiresShowtimeCheck('draft', 'active')).toBe(false);
    expect(requiresShowtimeCheck('inactive', 'active')).toBe(false);
    expect(requiresShowtimeCheck('inactive', 'inactive')).toBe(false);
  });
});
