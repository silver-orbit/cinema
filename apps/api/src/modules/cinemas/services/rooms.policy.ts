import { RoomException } from '../cinemas.errors';
import type { Room, RoomChanges, RoomStatus } from '../model/rooms.model';

/** Draft → active ↔ inactive → closed; closed is terminal. */
export const ALLOWED_ROOM_TRANSITIONS: Readonly<Record<RoomStatus, readonly RoomStatus[]>> = {
  draft: ['active'],
  active: ['inactive'],
  inactive: ['active', 'closed'],
  closed: [],
};

export function canTransitionRoomStatus(from: RoomStatus, to: RoomStatus): boolean {
  return ALLOWED_ROOM_TRANSITIONS[from].includes(to);
}

export function assertRoomTransition(from: RoomStatus, to: RoomStatus): void {
  if (from === 'closed') {
    throw new RoomException('ROOM.CLOSED', 'Closed rooms cannot be modified', 'status');
  }
  if (!canTransitionRoomStatus(from, to)) {
    throw new RoomException(
      'ROOM.INVALID_STATUS_TRANSITION',
      `Cannot change room status from ${from} to ${to}`,
      'status',
    );
  }
}

export function requiresRoomShowtimeCheck(from: RoomStatus, to: RoomStatus): boolean {
  return from !== to && (to === 'inactive' || to === 'closed');
}

export function isCapabilityNarrowed(
  before: Pick<Room, 'experiences' | 'supports3D'>,
  changes: Pick<RoomChanges, 'experiences' | 'supports3D'>,
): boolean {
  if (
    changes.experiences !== undefined &&
    before.experiences.some((exp) => !changes.experiences!.includes(exp))
  ) {
    return true;
  }
  return changes.supports3D === false && before.supports3D;
}
