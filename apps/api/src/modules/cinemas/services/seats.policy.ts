import type { SeatAvailability, SeatStatus } from '../model/layout.model';
import type { SeatClaimStatus } from './cinemas.ports';

/** Inactive physical seats are never sellable; active seats reflect live order claims. */
export function resolveSeatAvailability(
  seatStatus: SeatStatus,
  claim: SeatClaimStatus | undefined,
): SeatAvailability {
  if (seatStatus === 'inactive') return 'unavailable';
  if (claim === 'sold') return 'sold';
  if (claim === 'held') return 'held';
  return 'available';
}
