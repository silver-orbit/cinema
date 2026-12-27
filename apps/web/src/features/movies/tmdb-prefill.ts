import { MOVIE_GENRES, type MovieGenre } from '@repo/contracts';
import {
  formatNameList,
  parseNameList,
  slugifyTitle,
  type MovieFormValues,
} from '@/features/movies/movie.schema';
import { tKey } from '@/i18n';

const VALID_GENRES = new Set<string>(MOVIE_GENRES);

export type TmdbSearchItem = {
  tmdbId: number;
  title: string;
  originalTitle?: string | null;
  releaseDate?: string | null;
  posterUrl?: string | null;
};

export type TmdbSearchPage = {
  data: TmdbSearchItem[];
  meta: {
    page: number;
    totalPages: number;
    total: number;
  };
};

export type TmdbMovieDetail = {
  tmdbId: number;
  title?: string | null;
  originalTitle?: string | null;
  synopsis?: string | null;
  durationMinutes?: number | null;
  releaseDate?: string | null;
  ageRating?: string | null;
  posterUrl?: string | null;
  backdropUrl?: string | null;
  trailerUrl?: string | null;
  genres?: string[];
  castNames?: string[];
  directorNames?: string[];
};

/** Optional BE proxy client wired once #114 ships in OpenAPI. */
export type TmdbImportClient = {
  search: (
    params: { q: string; page: number; language?: string },
    signal?: AbortSignal,
  ) => Promise<TmdbSearchPage>;
  getDetail: (tmdbId: number, signal?: AbortSignal) => Promise<TmdbMovieDetail>;
};

export type TmdbPrefillField = Exclude<keyof MovieFormValues, 'isFeatured'>;

export const TMDB_FIELD_LABELS: Record<TmdbPrefillField, string> = {
  title: tKey('Title', 'admin'),
  slug: tKey('Slug', 'admin'),
  originalTitle: tKey('Original title', 'admin'),
  synopsis: tKey('Synopsis', 'admin'),
  durationMinutes: tKey('Duration', 'admin'),
  releaseDate: tKey('Release date', 'admin'),
  ageRating: tKey('Age rating', 'admin'),
  posterUrl: tKey('Poster URL', 'admin'),
  backdropUrl: tKey('Backdrop URL', 'admin'),
  trailerUrl: tKey('Trailer URL', 'admin'),
  genres: tKey('Genres', 'admin'),
  directorNames: tKey('Directors', 'admin'),
  castNames: tKey('Cast', 'admin'),
  tmdbId: tKey('TMDB ID', 'admin'),
};

function sanitizeGenres(raw: readonly string[] | undefined): MovieGenre[] {
  if (!raw?.length) return [];
  const seen = new Set<MovieGenre>();
  const out: MovieGenre[] = [];
  for (const name of raw) {
    if (VALID_GENRES.has(name) && !seen.has(name as MovieGenre)) {
      seen.add(name as MovieGenre);
      out.push(name as MovieGenre);
    }
  }
  return out;
}

function sanitizeNames(raw: readonly string[] | undefined): string[] {
  if (!raw?.length) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of raw) {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 100 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length === 50) break;
  }
  return out;
}

/**
 * Extracts only supported form fields from a TMDB detail response.
 * Blank or unsupported values are omitted so existing admin input is preserved.
 */
export function buildTmdbPrefillPatch(
  detail: TmdbMovieDetail,
  options: { generateSlug: boolean },
): Partial<Pick<MovieFormValues, TmdbPrefillField>> {
  const patch: Partial<Pick<MovieFormValues, TmdbPrefillField>> = {
    tmdbId: String(detail.tmdbId),
  };

  const title = detail.title?.trim();
  if (title) {
    patch.title = title;
    if (options.generateSlug) {
      const slug = slugifyTitle(title);
      if (slug) patch.slug = slug;
    }
  }

  const originalTitle = detail.originalTitle?.trim();
  if (originalTitle) patch.originalTitle = originalTitle;

  const synopsis = detail.synopsis?.trim();
  if (synopsis) patch.synopsis = synopsis;

  if (
    typeof detail.durationMinutes === 'number' &&
    Number.isInteger(detail.durationMinutes) &&
    detail.durationMinutes >= 1 &&
    detail.durationMinutes <= 600
  ) {
    patch.durationMinutes = String(detail.durationMinutes);
  }

  const releaseDate = detail.releaseDate?.trim();
  if (releaseDate) patch.releaseDate = releaseDate;

  const ageRating = detail.ageRating?.trim();
  if (ageRating) patch.ageRating = ageRating;

  const posterUrl = detail.posterUrl?.trim();
  if (posterUrl) patch.posterUrl = posterUrl;

  const backdropUrl = detail.backdropUrl?.trim();
  if (backdropUrl) patch.backdropUrl = backdropUrl;

  const trailerUrl = detail.trailerUrl?.trim();
  if (trailerUrl) patch.trailerUrl = trailerUrl;

  const genres = sanitizeGenres(detail.genres);
  if (genres.length > 0) patch.genres = genres;

  const directors = sanitizeNames(detail.directorNames);
  if (directors.length > 0) patch.directorNames = formatNameList(directors);

  const cast = sanitizeNames(detail.castNames);
  if (cast.length > 0) patch.castNames = formatNameList(cast);

  return patch;
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * Lists fields that already have a non-empty value in the form and would be
 * changed by applying `patch`, so the UI can ask confirmation before overwriting.
 */
export function findTmdbOverwriteFields(
  current: MovieFormValues,
  patch: Partial<Pick<MovieFormValues, TmdbPrefillField>>,
): TmdbPrefillField[] {
  const conflicts: TmdbPrefillField[] = [];
  const keys = Object.keys(patch) as TmdbPrefillField[];

  for (const key of keys) {
    if (key === 'genres') {
      const nextGenres = patch.genres;
      if (nextGenres && current.genres.length > 0 && !sameList(current.genres, nextGenres)) {
        conflicts.push('genres');
      }
      continue;
    }

    const nextVal = patch[key];
    if (typeof nextVal !== 'string') continue;

    if (key === 'directorNames' || key === 'castNames') {
      const curItems = parseNameList(current[key]);
      const nextItems = parseNameList(nextVal);
      if (curItems.length > 0 && !sameList(curItems, nextItems)) {
        conflicts.push(key);
      }
      continue;
    }

    const curVal = current[key].trim();
    if (curVal.length > 0 && curVal !== nextVal.trim()) {
      conflicts.push(key);
    }
  }

  return conflicts;
}

/** Merges a TMDB prefill patch into form values without mutating the original object. */
export function applyTmdbPrefill(
  current: MovieFormValues,
  patch: Partial<Pick<MovieFormValues, TmdbPrefillField>>,
): MovieFormValues {
  return {
    ...current,
    ...patch,
    genres: patch.genres ? [...patch.genres] : current.genres,
  };
}
