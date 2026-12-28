import type { BookingLookup, VerifyBookingLookup } from '@repo/contracts';
import { useMutation, useQuery, type QueryClient } from '@tanstack/react-query';
import {
  endBookingLookup,
  getGetLookedUpBookingQueryKey,
  getListLookedUpBookingsQueryKey,
  listLookedUpBookings,
  requestBookingLookup,
  useGetLookedUpBooking,
  verifyBookingLookup,
} from '@/api/generated/endpoints/orders/orders';
import type {
  BookingDetailResponse,
  BookingLookupSessionResponse,
  BookingSummaryPage,
} from '@/api/generated/model';
import { LOOKUP_RESULTS_PAGE_SIZE } from './booking-lookup.schema';

export type { BookingDetailResponse, BookingLookupSessionResponse, BookingSummaryPage };

/** How soon a screen left open notices that the lookup ended, and hides bookings and QR codes. */
const SESSION_CHECK_INTERVAL_MS = 30_000;

export const bookingLookupKeys = {
  lists: () => getListLookedUpBookingsQueryKey(),
  list: (page: number, limit = LOOKUP_RESULTS_PAGE_SIZE) =>
    getListLookedUpBookingsQueryKey({ page, limit }),
  detail: (orderId: string) => getGetLookedUpBookingQueryKey(orderId),
};

/** Removes both paginated list queries and per-order detail queries for guest lookup. */
export function clearBookingLookupCache(queryClient: QueryClient) {
  queryClient.removeQueries({
    predicate: ({ queryKey: [path] }) =>
      typeof path === 'string' &&
      (path === '/orders/lookup/results' || path.startsWith('/orders/lookup/results/')),
  });
}

/** Best effort: the lookup also ends by itself after 10 minutes. */
export function endGuestBookingLookup() {
  void endBookingLookup().catch(() => undefined);
}

export function useRequestGuestBookingLookup() {
  return useMutation({
    mutationFn: (payload: BookingLookup) => requestBookingLookup(payload),
  });
}

export function useVerifyGuestBookingLookup() {
  return useMutation({
    mutationFn: (payload: VerifyBookingLookup) => verifyBookingLookup(payload),
  });
}

export function useGuestBookingLookupResults(
  params: { page: number; limit?: number },
  options: {
    enabled: boolean;
    onSuccess?: (response: BookingSummaryPage) => void;
    onUnauthorized?: () => void;
  },
) {
  const limit = params.limit ?? LOOKUP_RESULTS_PAGE_SIZE;
  return useQuery({
    queryKey: bookingLookupKeys.list(params.page, limit),
    queryFn: async ({ signal }) => {
      try {
        const response = await listLookedUpBookings({ page: params.page, limit }, { signal });
        options.onSuccess?.(response);
        return response;
      } catch (error) {
        if (
          error instanceof Error &&
          'status' in error &&
          (error as { status?: unknown }).status === 401
        ) {
          options.onUnauthorized?.();
        }
        throw error;
      }
    },
    enabled: options.enabled,
    retry: false,
    refetchInterval: SESSION_CHECK_INTERVAL_MS,
    staleTime: 0,
    gcTime: 0,
  });
}

export function useGuestBookingLookupDetail(
  orderId: string | undefined,
  options: { enabled: boolean },
) {
  return useGetLookedUpBooking(orderId ?? '', {
    query: {
      enabled: options.enabled && Boolean(orderId),
      retry: false,
      refetchInterval: SESSION_CHECK_INTERVAL_MS,
      staleTime: 0,
      gcTime: 0,
    },
  });
}
