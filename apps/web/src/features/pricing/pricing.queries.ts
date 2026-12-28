import type { QueryClient } from '@tanstack/react-query';
import { useQuery } from '@tanstack/react-query';
import { getListCinemasQueryKey, listCinemas } from '@/api/generated/endpoints/cinemas/cinemas';
import {
  getListSeatTypesQueryKey,
  listSeatTypes,
} from '@/api/generated/endpoints/seat-types/seat-types';
import {
  getListShowtimesQueryKey,
  listShowtimes,
} from '@/api/generated/endpoints/showtimes/showtimes';
import type {
  CinemaAdmin,
  ListCinemasParams,
  ListShowtimesParams,
  SeatType,
  ShowtimeSchedule,
} from '@/api/generated/model';

/** Every screening price preview query key has the shape `/admin/showtimes/<id>/prices`. */
export function invalidatePreviews(queryClient: QueryClient) {
  return queryClient.invalidateQueries({
    predicate: (q) =>
      typeof q.queryKey[0] === 'string' &&
      /^\/admin\/showtimes\/[^/]+\/prices$/.test(q.queryKey[0]),
  });
}

/** List endpoints cap at 100 rows, so walk pages until a short page. */
async function fetchAllPages<T>(
  load: (page: number, signal?: AbortSignal) => Promise<{ data: T[] }>,
  signal?: AbortSignal,
): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; ; page += 1) {
    const next = await load(page, signal);
    all.push(...next.data);
    if (next.data.length < 100) break;
  }
  return all;
}

export function useAllSeatTypes() {
  return useQuery<SeatType[]>({
    queryKey: [...getListSeatTypesQueryKey({ limit: 100 }), 'all'],
    queryFn: ({ signal }) =>
      fetchAllPages((page, s) => listSeatTypes({ limit: 100, page }, { signal: s }), signal),
  });
}

export function useAllCinemas(
  params: Omit<ListCinemasParams, 'limit' | 'page'> = {},
  enabled = true,
) {
  return useQuery<CinemaAdmin[]>({
    queryKey: [...getListCinemasQueryKey({ ...params, limit: 100 }), 'all'],
    enabled,
    queryFn: ({ signal }) =>
      fetchAllPages(
        (page, s) => listCinemas({ ...params, limit: 100, page }, { signal: s }),
        signal,
      ),
  });
}

export function useAllShowtimes(
  params: Omit<ListShowtimesParams, 'limit' | 'page'>,
  enabled = true,
) {
  return useQuery<ShowtimeSchedule[]>({
    queryKey: [...getListShowtimesQueryKey({ ...params, limit: 100 }), 'all'],
    enabled,
    queryFn: ({ signal }) =>
      fetchAllPages(
        (page, s) => listShowtimes({ ...params, limit: 100, page }, { signal: s }),
        signal,
      ),
  });
}
