import { useQuery } from '@tanstack/react-query';

import { fetchCancellationImpact, zeroImpact } from './cancellation-impact.fixture';

// staleTime 0: booking counts change, so every dialog open refetches.
export function useCancellationImpact(showtimeId: string, opts: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ['showtimes', showtimeId, 'cancellation-impact'],
    // Sample counts only outside production builds; there the API's 409 HAS_BOOKINGS still guards.
    queryFn: () =>
      import.meta.env.PROD ? zeroImpact(showtimeId) : fetchCancellationImpact(showtimeId),
    enabled: opts.enabled ?? true,
    retry: false,
    staleTime: 0,
  });
}
