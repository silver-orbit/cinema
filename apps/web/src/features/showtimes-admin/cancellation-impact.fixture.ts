import { ApiError } from '@/api/client';

// Provisional shape until the cancellation impact endpoint lands in #214.
export type CancellationImpact = {
  showtimeId: string;
  paidOrders: number;
  pendingOrders: number;
  activeHolds: number;
  ticketsSold: number;
  seatsHeld: number;
  concessionItems: number;
  /** VND */
  paidAmount: number;
};

export const zeroImpact = (showtimeId: string): CancellationImpact => ({
  showtimeId,
  paidOrders: 0,
  pendingOrders: 0,
  activeHolds: 0,
  ticketsSold: 0,
  seatsHeld: 0,
  concessionItems: 0,
  paidAmount: 0,
});

function hash(id: string): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(h);
}

/** Deterministic: roughly one in three screenings has no bookings. */
function derived(showtimeId: string): CancellationImpact {
  const h = hash(showtimeId);
  if (h % 3 === 0) return zeroImpact(showtimeId);
  const paidOrders = 1 + (h % 5);
  const ticketsSold = paidOrders * 2 + (h % 3);
  return {
    showtimeId,
    paidOrders,
    pendingOrders: h % 4,
    activeHolds: h % 3,
    ticketsSold,
    seatsHeld: h % 6,
    concessionItems: h % 8,
    paidAmount: ticketsSold * 90000 + (h % 8) * 35000,
  };
}

const overrides = new Map<string, CancellationImpact | 'error'>();

export function setCancellationImpactOverride(
  showtimeId: string,
  impact: CancellationImpact | 'error',
) {
  overrides.set(showtimeId, impact);
}

export function resetCancellationImpactOverrides() {
  overrides.clear();
}

export async function fetchCancellationImpact(showtimeId: string): Promise<CancellationImpact> {
  await new Promise((resolve) => setTimeout(resolve, 300));
  const forced = overrides.get(showtimeId);
  if (forced === 'error') {
    throw new ApiError(500, 'SHOWTIME.IMPACT_UNAVAILABLE', 'Could not load booking impact');
  }
  return forced ?? derived(showtimeId);
}

export function hasBookings(impact: CancellationImpact): boolean {
  return impact.paidOrders + impact.pendingOrders + impact.activeHolds > 0;
}
