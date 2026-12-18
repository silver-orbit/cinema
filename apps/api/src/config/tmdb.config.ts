import type { Env } from './env';

export function createTmdbConfig(env: Env) {
  return Object.freeze({
    /** Sent only to api.themoviedb.org; never returned or logged. */
    accessToken: env.TMDB_ACCESS_TOKEN,
    timeoutMs: env.TMDB_TIMEOUT_MS,
  });
}

export type TmdbConfig = ReturnType<typeof createTmdbConfig>;
