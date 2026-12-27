import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getListMoviesQueryKey, listMovies } from '@/api/generated/endpoints/movies/movies';
import { useGetReportOverview } from '@/api/generated/endpoints/reports/reports';
import type { GetReportOverviewParams, MovieAdmin } from '@/api/generated/model';

/** List endpoints cap at 100 rows — walk pages until a short page. */
async function fetchAllMovies(signal?: AbortSignal): Promise<MovieAdmin[]> {
  const all: MovieAdmin[] = [];
  for (let page = 1; ; page += 1) {
    const next = await listMovies({ limit: 100, page }, { signal });
    all.push(...next.data);
    if (next.data.length < 100) break;
  }
  return all;
}

export function useAllMovies(enabled = true) {
  return useQuery<MovieAdmin[]>({
    queryKey: [...getListMoviesQueryKey({ limit: 100 }), 'all'],
    enabled,
    queryFn: ({ signal }) => fetchAllMovies(signal),
  });
}

export function useOverviewReport(params: GetReportOverviewParams, enabled = true) {
  const normalized: GetReportOverviewParams = {
    from: params.from,
    to: params.to,
    ...(params.cinemaId ? { cinemaId: params.cinemaId } : {}),
    ...(params.movieId ? { movieId: params.movieId } : {}),
  };
  return useGetReportOverview(normalized, {
    query: {
      enabled,
      placeholderData: keepPreviousData,
    },
  });
}
