import axios, { isAxiosError, type AxiosInstance } from 'axios';
import { z } from 'zod';
import { MOVIE_ERROR_CODE, MovieException, type MovieErrorCode } from '../movies.errors';

/** The only host the client calls; callers pass ids and search text, never URLs. */
export const TMDB_API_URL = 'https://api.themoviedb.org/3';

export const TMDB_LANGUAGES = ['vi-VN', 'en-US'] as const;
export type TmdbLanguage = (typeof TMDB_LANGUAGES)[number];

/** TMDB refuses later pages of a search. */
export const TMDB_MAX_PAGE = 500;
export const TMDB_PAGE_SIZE = 20;

// Only the fields the form uses. TMDB sends "" or null for missing dates and images.
const optionalText = z.string().nullish();

const searchResultSchema = z.object({
  id: z.int().positive(),
  title: z.string(),
  original_title: optionalText,
  release_date: optionalText,
  poster_path: optionalText,
});

const searchPageSchema = z.object({
  page: z.int(),
  results: z.array(searchResultSchema),
  total_results: z.int().nonnegative(),
});

const movieSchema = z.object({
  id: z.int().positive(),
  title: z.string(),
  original_title: optionalText,
  overview: optionalText,
  runtime: z.number().nullish(),
  release_date: optionalText,
  poster_path: optionalText,
  backdrop_path: optionalText,
  genres: z.array(z.object({ id: z.int(), name: z.string() })).default([]),
  credits: z
    .object({
      cast: z.array(z.object({ name: z.string(), order: z.number().nullish() })).default([]),
      crew: z.array(z.object({ name: z.string(), job: z.string().nullish() })).default([]),
    })
    .default({ cast: [], crew: [] }),
  videos: z
    .object({
      results: z
        .array(
          z.object({
            key: z.string(),
            site: z.string(),
            type: z.string(),
            official: z.boolean().nullish(),
            iso_639_1: z.string().nullish(),
          }),
        )
        .default([]),
    })
    .default({ results: [] }),
});

export type TmdbSearchResult = z.infer<typeof searchResultSchema>;
export type TmdbSearchPage = z.infer<typeof searchPageSchema>;
export type TmdbMovie = z.infer<typeof movieSchema>;

export type TmdbClientOptions = {
  /** Read Access Token from the TMDB account settings. Undefined turns the client off. */
  accessToken: string | undefined;
  timeoutMs: number;
};

/** Reads movies from TMDB. Never writes anywhere. */
export class TmdbClient {
  private readonly http: AxiosInstance | undefined;

  /** `http` is for tests; it must already carry the token. */
  constructor({ accessToken, timeoutMs }: TmdbClientOptions, http?: AxiosInstance) {
    this.http =
      http ??
      (accessToken
        ? axios.create({
            baseURL: TMDB_API_URL,
            timeout: timeoutMs,
            maxRedirects: 0,
            headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
          })
        : undefined);
  }

  search(query: string, page: number, language: TmdbLanguage): Promise<TmdbSearchPage> {
    return this.get(searchPageSchema, '/search/movie', {
      query,
      page,
      language,
      include_adult: false,
    });
  }

  movie(tmdbId: number, language: TmdbLanguage): Promise<TmdbMovie> {
    return this.get(movieSchema, `/movie/${tmdbId}`, {
      language,
      append_to_response: 'credits,videos',
      // Trailers in the page language first, then English ones and those without a language.
      include_video_language: `${language.slice(0, 2)},en,null`,
    });
  }

  private async get<S extends z.ZodType>(
    schema: S,
    path: string,
    params: Record<string, string | number | boolean>,
  ): Promise<z.output<S>> {
    if (!this.http) {
      throw new MovieException(MOVIE_ERROR_CODE.IMPORT_NOT_CONFIGURED, 'TMDB is not configured');
    }

    let data: unknown;
    try {
      // axios encodes params, so search text cannot change the path or add parameters.
      ({ data } = await this.http.get<unknown>(path, { params }));
    } catch (error) {
      throw toImportException(error);
    }

    const parsed = schema.safeParse(data);
    if (!parsed.success) {
      throw importError(MOVIE_ERROR_CODE.IMPORT_BAD_GATEWAY, 'TMDB sent an unexpected response', {
        reason: 'invalid_response',
      });
    }
    return parsed.data;
  }
}

const MESSAGES: Partial<Record<MovieErrorCode, string>> = {
  [MOVIE_ERROR_CODE.IMPORT_NOT_FOUND]: 'Movie not found on TMDB',
  [MOVIE_ERROR_CODE.IMPORT_UNAVAILABLE]: 'TMDB is unavailable, try again later',
  [MOVIE_ERROR_CODE.IMPORT_BAD_GATEWAY]: 'TMDB returned an error',
  [MOVIE_ERROR_CODE.IMPORT_TIMEOUT]: 'TMDB did not answer in time',
};

/**
 * Maps a failed call without keeping the axios error: it holds the request headers, so the
 * token would reach the error log. Only the upstream status or network code is kept.
 */
function toImportException(error: unknown): MovieException {
  if (!isAxiosError(error)) {
    return importError(MOVIE_ERROR_CODE.IMPORT_UNAVAILABLE, undefined, { reason: 'unknown' });
  }

  const status = error.response?.status;
  if (status === undefined) {
    const timedOut = error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT';
    return importError(
      timedOut ? MOVIE_ERROR_CODE.IMPORT_TIMEOUT : MOVIE_ERROR_CODE.IMPORT_UNAVAILABLE,
      undefined,
      { reason: error.code ?? 'network' },
    );
  }
  if (status === 404) return importError(MOVIE_ERROR_CODE.IMPORT_NOT_FOUND, undefined, { status });
  if (status === 429 || status === 503) {
    return importError(MOVIE_ERROR_CODE.IMPORT_UNAVAILABLE, undefined, { status });
  }
  // 401 means our token is wrong, 5xx and the rest are TMDB failures: neither is the caller's fault.
  return importError(MOVIE_ERROR_CODE.IMPORT_BAD_GATEWAY, undefined, { status });
}

function importError(
  code: MovieErrorCode,
  message = MESSAGES[code] ?? 'TMDB request failed',
  cause: { status?: number; reason?: string },
): MovieException {
  return new MovieException(code, message, undefined, { upstream: 'tmdb', ...cause });
}
