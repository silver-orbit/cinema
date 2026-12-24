import type { BookingLookup, VerifyBookingLookup } from '@repo/contracts';
import { useMutation, useQuery, type QueryClient } from '@tanstack/react-query';
import {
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

export const bookingLookupKeys = {
  all: ['/orders/lookup/results'] as const,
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
    refetchOnWindowFocus: false,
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
      refetchOnWindowFocus: false,
      staleTime: 0,
      gcTime: 0,
    },
  });
}
