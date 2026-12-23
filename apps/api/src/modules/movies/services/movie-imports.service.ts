import { MOVIE_GENRES, type MovieGenre } from '@repo/contracts';
import {
  TMDB_MAX_PAGE,
  TMDB_PAGE_SIZE,
  type TmdbClient,
  type TmdbLanguage,
  type TmdbMovie,
  type TmdbSearchResult,
} from '../model/tmdb.client';

const IMAGE_URL = 'https://image.tmdb.org/t/p';
const YOUTUBE_URL = 'https://www.youtube.com/watch?v=';

/**
 * TMDB genre ids, which stay the same in every language, mapped to MOVIE_GENRES.
 * Science Fiction (878) is called Sci-Fi here.
 */
export const TMDB_GENRE_IDS: Readonly<Record<number, MovieGenre>> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Sci-Fi',
  10770: 'TV Movie',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
};

/** Same limits as the movie form (createMovieBodySchema), so a draft can be saved as is. */
const LIMITS = { title: 200, synopsis: 5000, name: 100, cast: 20, directors: 50 } as const;

export type TmdbMovieSummary = {
  tmdbId: number;
  title: string;
  originalTitle: string | null;
  releaseDate: string | null;
  posterUrl: string | null;
};

/** Values to prefill the movie form. Nothing is saved: the admin reviews them, then POST /admin/movies. */
export type TmdbMovieDraft = TmdbMovieSummary & {
  synopsis: string | null;
  durationMinutes: number | null;
  backdropUrl: string | null;
  trailerUrl: string | null;
  genres: MovieGenre[];
  /** TMDB genres without a MOVIE_GENRES match, for the admin to check by hand. */
  unmatchedGenres: string[];
  directorNames: string[];
  castNames: string[];
};

export type TmdbSearchQuery = { q: string; page: number; language: TmdbLanguage };

export class MovieImportsService {
  constructor(private readonly tmdb: TmdbClient) {}

  async search({ q, page, language }: TmdbSearchQuery) {
    const result = await this.tmdb.search(q, page, language);
    return {
      items: result.results.map(toSummary),
      page,
      limit: TMDB_PAGE_SIZE,
      // TMDB counts every match but serves only the first 500 pages.
      total: Math.min(result.total_results, TMDB_MAX_PAGE * TMDB_PAGE_SIZE),
    };
  }

  async get(tmdbId: number, language: TmdbLanguage): Promise<TmdbMovieDraft> {
    return toDraft(await this.tmdb.movie(tmdbId, language));
  }
}

export function toSummary(movie: TmdbSearchResult | TmdbMovie): TmdbMovieSummary {
  return {
    tmdbId: movie.id,
    title: clip(movie.title, LIMITS.title) ?? String(movie.id),
    originalTitle: clip(movie.original_title, LIMITS.title),
    releaseDate: isoDate(movie.release_date),
    posterUrl: imageUrl('w500', movie.poster_path),
  };
}

export function toDraft(movie: TmdbMovie): TmdbMovieDraft {
  const genres: MovieGenre[] = [];
  const unmatchedGenres: string[] = [];
  for (const genre of movie.genres) {
    const match = TMDB_GENRE_IDS[genre.id];
    if (match) {
      if (!genres.includes(match)) genres.push(match);
    } else {
      const name = clip(genre.name, LIMITS.name);
      if (name && !unmatchedGenres.includes(name)) unmatchedGenres.push(name);
    }
  }

  const cast = [...movie.credits.cast].sort(
    (a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER),
  );

  return {
    ...toSummary(movie),
    synopsis: clip(movie.overview, LIMITS.synopsis),
    durationMinutes: duration(movie.runtime),
    backdropUrl: imageUrl('w1280', movie.backdrop_path),
    trailerUrl: trailerUrl(movie.videos.results),
    // Keep MOVIE_GENRES order so the form shows them the same way as saved movies.
    genres: MOVIE_GENRES.filter((genre) => genres.includes(genre)),
    unmatchedGenres,
    directorNames: names(
      movie.credits.crew.filter((member) => member.job === 'Director'),
      LIMITS.directors,
    ),
    castNames: names(cast, LIMITS.cast),
  };
}

function clip(value: string | null | undefined, max: number): string | null {
  const text = value?.replace(/\0/g, '').trim();
  return text ? text.slice(0, max).trim() : null;
}

function isoDate(value: string | null | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : value;
}

/** The form accepts 1–600 minutes; TMDB sends 0 when it does not know. */
function duration(runtime: number | null | undefined): number | null {
  if (!runtime || !Number.isInteger(runtime) || runtime < 1 || runtime > 600) return null;
  return runtime;
}

/** TMDB image paths look like /abc123.jpg; anything else is dropped rather than put in a URL. */
function imageUrl(size: string, path: string | null | undefined): string | null {
  return path && /^\/[\w-]+\.(jpg|jpeg|png|webp)$/i.test(path)
    ? `${IMAGE_URL}/${size}${path}`
    : null;
}

type Video = TmdbMovie['videos']['results'][number];

/** An official YouTube trailer if there is one, else any YouTube trailer, in TMDB's order. */
function trailerUrl(videos: Video[]): string | null {
  const trailers = videos.filter(
    (video) =>
      video.site === 'YouTube' && video.type === 'Trailer' && /^[\w-]{1,64}$/.test(video.key),
  );
  const best = trailers.find((video) => video.official) ?? trailers[0];
  return best ? YOUTUBE_URL + best.key : null;
}

function names(people: { name: string }[], max: number): string[] {
  const result: string[] = [];
  for (const person of people) {
    const name = clip(person.name, LIMITS.name);
    if (name && !result.includes(name)) result.push(name);
    if (result.length === max) break;
  }
  return result;
}
