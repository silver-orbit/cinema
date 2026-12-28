import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getListMoviesQueryKey, listMovies } from '@/api/generated/endpoints/movies/movies';
import {
  useGetReportCinemas,
  useGetReportConcessions,
  useGetReportMovies,
  useGetReportOverview,
  useGetReportTimeSlots,
} from '@/api/generated/endpoints/reports/reports';
import type {
  GetReportCinemasParams,
  GetReportConcessionsParams,
  GetReportMoviesParams,
  GetReportOverviewParams,
  GetReportTimeSlotsParams,
  MovieAdmin,
} from '@/api/generated/model';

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

function normalizeBaseFilter(params: GetReportOverviewParams): GetReportOverviewParams {
  return {
    from: params.from,
    to: params.to,
    ...(params.cinemaId ? { cinemaId: params.cinemaId } : {}),
    ...(params.movieId ? { movieId: params.movieId } : {}),
  };
}

export function useOverviewReport(params: GetReportOverviewParams, enabled = true) {
  return useGetReportOverview(normalizeBaseFilter(params), {
    query: {
      enabled,
      placeholderData: keepPreviousData,
    },
  });
}

export function useMovieRankingsReport(params: GetReportMoviesParams, enabled = true) {
  const normalized: GetReportMoviesParams = {
    ...normalizeBaseFilter(params),
    ...(params.sort ? { sort: params.sort } : {}),
    ...(params.page ? { page: params.page } : {}),
    ...(params.limit ? { limit: params.limit } : {}),
  };
  return useGetReportMovies(normalized, {
    query: {
      enabled,
      placeholderData: keepPreviousData,
    },
  });
}

export function useCinemaComparisonReport(params: GetReportCinemasParams, enabled = true) {
  return useGetReportCinemas(normalizeBaseFilter(params), {
    query: {
      enabled,
      placeholderData: keepPreviousData,
    },
  });
}

export function useTimeSlotsReport(params: GetReportTimeSlotsParams, enabled = true) {
  return useGetReportTimeSlots(normalizeBaseFilter(params), {
    query: {
      enabled,
      placeholderData: keepPreviousData,
    },
  });
}

export function useConcessionsReport(params: GetReportConcessionsParams, enabled = true) {
  const normalized: GetReportConcessionsParams = {
    ...normalizeBaseFilter(params),
    ...(params.limit ? { limit: params.limit } : {}),
  };
  return useGetReportConcessions(normalized, {
    query: {
      enabled,
      placeholderData: keepPreviousData,
    },
  });
}
