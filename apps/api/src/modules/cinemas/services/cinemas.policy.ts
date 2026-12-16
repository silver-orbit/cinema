import { CinemaException } from '../cinemas.errors';
import type { CinemaStatus } from '../model/cinemas.model';

/** Draft → active ↔ inactive → closed; closed is terminal. */
export const ALLOWED_CINEMA_TRANSITIONS: Readonly<Record<CinemaStatus, readonly CinemaStatus[]>> = {
  draft: ['active'],
  active: ['inactive', 'closed'],
  inactive: ['active', 'closed'],
  closed: [],
};

export function canTransitionCinemaStatus(from: CinemaStatus, to: CinemaStatus): boolean {
  return ALLOWED_CINEMA_TRANSITIONS[from].includes(to);
}

export function assertCinemaTransition(from: CinemaStatus, to: CinemaStatus): void {
  if (from === 'closed') {
    throw new CinemaException('CINEMA.CLOSED', 'Closed cinemas cannot be modified', 'status');
  }
  if (!canTransitionCinemaStatus(from, to)) {
    throw new CinemaException(
      'CINEMA.INVALID_STATUS_TRANSITION',
      `Cannot change cinema status from ${from} to ${to}`,
      'status',
    );
  }
}

export function requiresShowtimeCheck(from: CinemaStatus, to: CinemaStatus): boolean {
  return from !== to && (to === 'inactive' || to === 'closed');
}
