import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getListMoviesQueryKey, listMovies } from '@/api/generated/endpoints/movies/movies';
import type { MovieAdmin } from '@/api/generated/model';
import {
  getCinemaComparisonReport,
  getConcessionsReport,
  getMovieRankingsReport,
  getOverviewReport,
  getTimeSlotsReport,
  type CinemaReportItem,
  type ConcessionReportItem,
  type ConcessionReportQuery,
  type MovieReportQuery,
  type MovieReportResponse,
  type OverviewReportResponse,
  type ReportFilterQuery,
  type ReportFixtureOptions,
  type TimeSlotReportItem,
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

/** TODO(#274): swap to Orval GET /admin/reports/movies hook once #274 merges to OpenAPI. */
export function useMovieRankingsReport(
  query: MovieReportQuery,
  enabled = true,
  options?: ReportFixtureOptions,
) {
  return useQuery<MovieReportResponse>({
    queryKey: ['reports', 'movies', query, ...optionKeys(options)],
    enabled,
    queryFn: () => getMovieRankingsReport(query, options),
    placeholderData: keepPreviousData,
  });
}

/**
 * TODO(#274): swap to Orval GET /admin/reports/cinemas hook once #274 merges to OpenAPI.
 * Admin only — callers MUST pass `enabled: isAdmin && ...` so managers never call this endpoint.
 */
export function useCinemaComparisonReport(
  query: ReportFilterQuery,
  enabled = true,
  options?: ReportFixtureOptions,
) {
  return useQuery<CinemaReportItem[]>({
    queryKey: ['reports', 'cinemas', query, ...optionKeys(options)],
    enabled,
    queryFn: () => getCinemaComparisonReport(query, options),
    placeholderData: keepPreviousData,
  });
}

/** TODO(#274): swap to Orval GET /admin/reports/time-slots hook once #274 merges to OpenAPI. */
export function useTimeSlotsReport(
  query: ReportFilterQuery,
  enabled = true,
  options?: ReportFixtureOptions,
) {
  return useQuery<TimeSlotReportItem[]>({
    queryKey: ['reports', 'time-slots', query, ...optionKeys(options)],
    enabled,
    queryFn: () => getTimeSlotsReport(query, options),
    placeholderData: keepPreviousData,
  });
}

/** TODO(#274): swap to Orval GET /admin/reports/concessions hook once #274 merges to OpenAPI. */
export function useConcessionsReport(
  query: ConcessionReportQuery,
  enabled = true,
  options?: ReportFixtureOptions,
) {
  return useQuery<ConcessionReportItem[]>({
    queryKey: ['reports', 'concessions', query, ...optionKeys(options)],
    enabled,
    queryFn: () => getConcessionsReport(query, options),
    placeholderData: keepPreviousData,
  });
}
