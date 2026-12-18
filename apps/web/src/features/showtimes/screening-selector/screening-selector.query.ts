import { useInfiniteQuery } from '@tanstack/react-query';
import {
  getListCatalogShowtimesQueryKey,
  listCatalogShowtimes,
} from '@/api/generated/endpoints/showtimes/showtimes';
import type { ListCatalogShowtimesParams } from '@/api/generated/model';
import type { ScreeningFilters } from './screening-selector.search';

export const SCREENING_PAGE_LIMIT = 100;

type SelectorContext = { movieId?: string; cinemaId?: string; showDate?: string };

export function toListCatalogShowtimesParams(
  context: SelectorContext,
  filters: ScreeningFilters,
): ListCatalogShowtimesParams {
  return {
    movieId: context.movieId,
    cinemaId: context.cinemaId ?? (context.movieId ? filters.cinema : undefined),
    showDate: context.showDate,
    dimension: filters.dimension,
    experience: filters.experience,
  };
}

/**
 * Query key without page/limit; invalidate this (or `getListCatalogShowtimesQueryKey()`) to
 * refresh the selector (#139). The `infinite` suffix keeps its paged cache apart from plain
 * `useListCatalogShowtimes` queries with the same params.
 */
export const getScreeningShowtimesQueryKey = (
  context: SelectorContext,
  filters: ScreeningFilters,
) =>
  [
    ...getListCatalogShowtimesQueryKey(toListCatalogShowtimesParams(context, filters)),
    'infinite',
  ] as const;

export function useScreeningShowtimes(context: SelectorContext, filters: ScreeningFilters) {
  const params = toListCatalogShowtimesParams(context, filters);
  return useInfiniteQuery({
    queryKey: getScreeningShowtimesQueryKey(context, filters),
    queryFn: ({ pageParam, signal }) =>
      listCatalogShowtimes({ ...params, page: pageParam, limit: SCREENING_PAGE_LIMIT }, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last) =>
      last.meta.page < last.meta.totalPages ? last.meta.page + 1 : undefined,
  });
}
