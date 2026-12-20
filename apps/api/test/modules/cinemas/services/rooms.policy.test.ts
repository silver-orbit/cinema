import type { RoomStatus } from '@/modules/cinemas/model/rooms.model';
import {
  assertRoomTransition,
  canTransitionRoomStatus,
  isCapabilityNarrowed,
  requiresRoomShowtimeCheck,
} from '@/modules/cinemas/services/rooms.policy';
import { describe, expect, it } from 'vitest';

describe('rooms.policy', () => {
  it.each<[RoomStatus, RoomStatus]>([
    ['draft', 'active'],
    ['active', 'inactive'],
    ['inactive', 'active'],
    ['inactive', 'closed'],
  ])('allows transition %s → %s', (from, to) => {
    expect(canTransitionRoomStatus(from, to)).toBe(true);
    expect(() => assertRoomTransition(from, to)).not.toThrow();
  });

  it.each<[RoomStatus, RoomStatus]>([
    ['draft', 'inactive'],
    ['draft', 'closed'],
    ['active', 'draft'],
    ['active', 'closed'],
    ['inactive', 'draft'],
  ])('rejects invalid transition %s → %s with ROOM.INVALID_STATUS_TRANSITION', (from, to) => {
    expect(canTransitionRoomStatus(from, to)).toBe(false);
    expect(() => assertRoomTransition(from, to)).toThrowError(
      expect.objectContaining({ code: 'ROOM.INVALID_STATUS_TRANSITION' }),
    );
  });

  it.each<RoomStatus>(['draft', 'active', 'inactive', 'closed'])(
    'treats closed as terminal when transitioning closed → %s',
    (to) => {
      expect(canTransitionRoomStatus('closed', to)).toBe(false);
      expect(() => assertRoomTransition('closed', to)).toThrowError(
        expect.objectContaining({ code: 'ROOM.CLOSED' }),
      );
    },
  );

  it('requires showtime check only when moving into inactive or closed', () => {
    expect(requiresRoomShowtimeCheck('active', 'inactive')).toBe(true);
    expect(requiresRoomShowtimeCheck('active', 'closed')).toBe(true);
    expect(requiresRoomShowtimeCheck('inactive', 'closed')).toBe(true);

    expect(requiresRoomShowtimeCheck('draft', 'active')).toBe(false);
    expect(requiresRoomShowtimeCheck('inactive', 'active')).toBe(false);
    expect(requiresRoomShowtimeCheck('inactive', 'inactive')).toBe(false);
  });

  it('detects capability narrowing when removing an experience or disabling 3D', () => {
    const before = {
      experiences: ['STANDARD', 'IMAX'] as ('STANDARD' | 'IMAX')[],
      supports3D: true,
    };

    expect(isCapabilityNarrowed(before, {})).toBe(false);
    expect(
      isCapabilityNarrowed(before, { experiences: ['IMAX', 'STANDARD', '4DX'], supports3D: true }),
    ).toBe(false);
    expect(isCapabilityNarrowed(before, { experiences: ['STANDARD'] })).toBe(true);
    expect(isCapabilityNarrowed(before, { supports3D: false })).toBe(true);
    expect(
      isCapabilityNarrowed({ experiences: ['STANDARD'], supports3D: false }, { supports3D: true }),
    ).toBe(false);
  });
});
