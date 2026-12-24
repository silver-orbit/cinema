import { useQuery } from '@tanstack/react-query';
import { getListMoviesQueryKey, listMovies } from '@/api/generated/endpoints/movies/movies';
import type { MovieAdmin } from '@/api/generated/model';
import {
  getReport,
  type ReportCinemaRef,
  type ReportMovieRef,
  type ReportQuery,
  type ReportResponse,
} from './reports.fixture';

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

/** Provisional until #214: reads the reports fixture, not a real endpoint. */
export function useReport(
  query: ReportQuery,
  enabled = true,
  options?: { cinemas?: readonly ReportCinemaRef[]; movies?: readonly ReportMovieRef[] },
) {
  return useQuery<ReportResponse>({
    queryKey: [
      'reports',
      'summary',
      query,
      options?.cinemas?.map((c) => c.id) ?? null,
      options?.movies?.map((m) => m.id) ?? null,
    ],
    enabled,
    placeholderData: (previousData, previousQuery) => {
      const prev = previousQuery?.queryKey[2] as ReportQuery | undefined;
      return prev?.cinemaId === query.cinemaId ? previousData : undefined;
    },
    queryFn: () => getReport(query, options),
  });
}
