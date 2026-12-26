import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getListMoviesQueryKey, listMovies } from '@/api/generated/endpoints/movies/movies';
import type { MovieAdmin } from '@/api/generated/model';
import {
  getOverviewReport,
  type OverviewReportResponse,
  type ReportFilterQuery,
  type ReportFixtureOptions,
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

function optionKeys(options?: ReportFixtureOptions) {
  return [
    options?.cinemas?.map((c) => c.id) ?? null,
    options?.movies?.map((m) => m.id) ?? null,
  ] as const;
}

/** TODO(#273): swap to Orval GET /admin/reports/overview hook once #273 merges to OpenAPI. */
export function useOverviewReport(
  query: ReportFilterQuery,
  enabled = true,
  options?: ReportFixtureOptions,
) {
  return useQuery<OverviewReportResponse>({
    queryKey: ['reports', 'overview', query, ...optionKeys(options)],
    enabled,
    queryFn: () => getOverviewReport(query, options),
    placeholderData: keepPreviousData,
  });
}
