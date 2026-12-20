import type { QueryClient } from '@tanstack/react-query';
import { useQuery } from '@tanstack/react-query';
import {
  getListSeatTypesQueryKey,
  listSeatTypes,
} from '@/api/generated/endpoints/seat-types/seat-types';
import type { SeatType } from '@/api/generated/model';

/** Every screening price preview query key has the shape `/showtimes/<id>/prices`. */
export function invalidatePreviews(queryClient: QueryClient) {
  return queryClient.invalidateQueries({
    predicate: (q) =>
      typeof q.queryKey[0] === 'string' && /^\/showtimes\/[^/]+\/prices$/.test(q.queryKey[0]),
  });
}

/** All seat types, fetched page by page (the list endpoint caps at 100 rows). */
export function useAllSeatTypes() {
  return useQuery<SeatType[]>({
    queryKey: [...getListSeatTypesQueryKey({ limit: 100 }), 'all'],
    queryFn: async ({ signal }) => {
      const all: SeatType[] = [];
      for (let page = 1; ; page += 1) {
        const next = await listSeatTypes({ limit: 100, page }, { signal });
        all.push(...next.data);
        if (next.data.length === 0 || next.data.length < 100) break;
      }
      return all;
    },
  });
}
