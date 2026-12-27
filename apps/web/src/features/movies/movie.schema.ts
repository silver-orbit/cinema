import { MOVIE_GENRES, type MovieGenre } from '@repo/contracts';
import { z } from 'zod';
import type { CreateMovieRequest, MovieAdmin, UpdateMovieRequest } from '@/api/generated/model';
import { tKey } from '@/i18n';

export const AGE_RATING_SUGGESTIONS = ['P', 'K', 'T13', 'T16', 'T18', 'C'] as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_INT32 = 2_147_483_647;

export function isUuid(value: string | undefined): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

/** Converts a movie title into a lower-case hyphenated slug (strips accents). */
export function slugifyTitle(title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 200)
    .replace(/-+$/g, '');
  return slug === 'suggestions' ? 'suggestions-movie' : slug;
}

/** Parses comma- or newline-separated names, keeping display order. */
export function parseNameList(raw: string): string[] {
  return raw
    .split(/[,\n]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function formatNameList(names: readonly string[]): string {
  return names.join(', ');
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value) || value.startsWith('0000')) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const optionalUrlField = z
  .string()
  .trim()
  .max(2048, tKey('URL must be at most 2048 characters', 'admin'))
  .refine(
    (v) => v === '' || isValidHttpUrl(v),
    tKey('Use a valid http:// or https:// URL', 'admin'),
  );

const optionalNameListField = z
  .string()
  .refine((v) => !v.includes('\0'), tKey('Must not contain a NUL character', 'admin'))
  .superRefine((raw, ctx) => {
    const items = parseNameList(raw);
    if (items.length > 50) {
      ctx.addIssue({ code: 'custom', message: tKey('Enter at most 50 names', 'admin') });
      return;
    }
    if (items.some((name) => name.length > 100)) {
      ctx.addIssue({
        code: 'custom',
        message: tKey('Each name must be at most 100 characters', 'admin'),
      });
      return;
    }
    if (new Set(items).size !== items.length) {
      ctx.addIssue({ code: 'custom', message: tKey('Remove duplicate names', 'admin') });
    }
  });

export const movieFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, tKey('Title is required', 'admin'))
    .max(200, tKey('Title must be at most 200 characters', 'admin'))
    .refine((v) => !v.includes('\0'), tKey('Must not contain a NUL character', 'admin')),
  slug: z
    .string()
    .trim()
    .min(1, tKey('Slug is required', 'admin'))
    .max(200, tKey('Slug must be at most 200 characters', 'admin'))
    .regex(SLUG_RE, tKey('Use lower-case letters, digits and single hyphens', 'admin'))
    .refine((v) => v !== 'suggestions', tKey('The slug "suggestions" is reserved', 'admin')),
  originalTitle: z
    .string()
    .trim()
    .max(200, tKey('Original title must be at most 200 characters', 'admin'))
    .refine((v) => !v.includes('\0'), tKey('Must not contain a NUL character', 'admin')),
  synopsis: z
    .string()
    .trim()
    .max(5000, tKey('Synopsis must be at most 5000 characters', 'admin'))
    .refine((v) => !v.includes('\0'), tKey('Must not contain a NUL character', 'admin')),
  durationMinutes: z
    .string()
    .trim()
    .refine(
      (v) => {
        if (v === '') return true;
        if (!/^\d+$/.test(v)) return false;
        const n = Number(v);
        return Number.isInteger(n) && n >= 1 && n <= 600;
      },
      tKey('Enter a whole number between 1 and 600 minutes', 'admin'),
    ),
  releaseDate: z
    .string()
    .trim()
    .refine((v) => v === '' || isValidIsoDate(v), tKey('Enter a valid date (YYYY-MM-DD)', 'admin')),
  ageRating: z
    .string()
    .trim()
    .max(20, tKey('Age rating must be at most 20 characters', 'admin'))
    .refine((v) => !v.includes('\0'), tKey('Must not contain a NUL character', 'admin')),
  posterUrl: optionalUrlField,
  backdropUrl: optionalUrlField,
  trailerUrl: optionalUrlField,
  genres: z.array(z.enum(MOVIE_GENRES)).max(MOVIE_GENRES.length),
  directorNames: optionalNameListField,
  castNames: optionalNameListField,
  tmdbId: z
    .string()
    .trim()
    .refine(
      (v) => {
        if (v === '') return true;
        if (!/^\d+$/.test(v)) return false;
        const n = Number(v);
        return Number.isInteger(n) && n >= 1 && n <= MAX_INT32;
      },
      tKey('Enter a valid positive TMDB ID', 'admin'),
    ),
  isFeatured: z.boolean(),
});

export type MovieFormValues = z.infer<typeof movieFormSchema>;

export const EMPTY_MOVIE_FORM_VALUES: MovieFormValues = {
  title: '',
  slug: '',
  originalTitle: '',
  synopsis: '',
  durationMinutes: '',
  releaseDate: '',
  ageRating: '',
  posterUrl: '',
  backdropUrl: '',
  trailerUrl: '',
  genres: [],
  directorNames: '',
  castNames: '',
  tmdbId: '',
  isFeatured: false,
};

export function movieToFormValues(movie: MovieAdmin): MovieFormValues {
  return {
    title: movie.title,
    slug: movie.slug,
    originalTitle: movie.originalTitle ?? '',
    synopsis: movie.synopsis ?? '',
    durationMinutes: movie.durationMinutes !== null ? String(movie.durationMinutes) : '',
    releaseDate: movie.releaseDate ?? '',
    ageRating: movie.ageRating ?? '',
    posterUrl: movie.posterUrl ?? '',
    backdropUrl: movie.backdropUrl ?? '',
    trailerUrl: movie.trailerUrl ?? '',
    genres: [...(movie.genres as MovieGenre[])],
    directorNames: formatNameList(movie.directorNames),
    castNames: formatNameList(movie.castNames),
    tmdbId: movie.tmdbId !== null ? String(movie.tmdbId) : '',
    isFeatured: movie.isFeatured,
  };
}

function toOptionalPositiveInt(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return Number(trimmed);
}

function toOptionalText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, idx) => item === b[idx]);
}

/** Builds the POST /admin/movies payload, omitting blank optional fields for drafts. */
export function toCreateMovieRequest(values: MovieFormValues): CreateMovieRequest {
  const payload: CreateMovieRequest = {
    title: values.title.trim(),
    slug: values.slug.trim(),
    genres: values.genres,
    directorNames: parseNameList(values.directorNames),
    castNames: parseNameList(values.castNames),
    isFeatured: values.isFeatured,
  };

  const originalTitle = toOptionalText(values.originalTitle);
  if (originalTitle !== null) payload.originalTitle = originalTitle;

  const synopsis = toOptionalText(values.synopsis);
  if (synopsis !== null) payload.synopsis = synopsis;

  const durationMinutes = toOptionalPositiveInt(values.durationMinutes);
  if (durationMinutes !== null) payload.durationMinutes = durationMinutes;

  const releaseDate = toOptionalText(values.releaseDate);
  if (releaseDate !== null) payload.releaseDate = releaseDate;

  const ageRating = toOptionalText(values.ageRating);
  if (ageRating !== null) payload.ageRating = ageRating;

  const posterUrl = toOptionalText(values.posterUrl);
  if (posterUrl !== null) payload.posterUrl = posterUrl;

  const backdropUrl = toOptionalText(values.backdropUrl);
  if (backdropUrl !== null) payload.backdropUrl = backdropUrl;

  const trailerUrl = toOptionalText(values.trailerUrl);
  if (trailerUrl !== null) payload.trailerUrl = trailerUrl;

  const tmdbId = toOptionalPositiveInt(values.tmdbId);
  if (tmdbId !== null) payload.tmdbId = tmdbId;

  return payload;
}

/**
 * Only sends fields that changed against the loaded movie.
 * Note: backend `updateMovieBodySchema` accepts `null` to clear nullable URL fields
 * (`posterUrl`, `backdropUrl`, `trailerUrl`), though OpenAPI generated `string | undefined`.
 */
export function diffMovieUpdate(current: MovieAdmin, values: MovieFormValues): UpdateMovieRequest {
  const patch: UpdateMovieRequest = {};

  const title = values.title.trim();
  if (title !== current.title) patch.title = title;

  const slug = values.slug.trim();
  if (slug !== current.slug) patch.slug = slug;

  const originalTitle = toOptionalText(values.originalTitle);
  if (originalTitle !== current.originalTitle) patch.originalTitle = originalTitle;

  const synopsis = toOptionalText(values.synopsis);
  if (synopsis !== current.synopsis) patch.synopsis = synopsis;

  const durationMinutes = toOptionalPositiveInt(values.durationMinutes);
  if (durationMinutes !== current.durationMinutes) patch.durationMinutes = durationMinutes;

  const releaseDate = toOptionalText(values.releaseDate);
  if (releaseDate !== current.releaseDate) patch.releaseDate = releaseDate;

  const ageRating = toOptionalText(values.ageRating);
  if (ageRating !== current.ageRating) patch.ageRating = ageRating;

  const posterUrl = toOptionalText(values.posterUrl);
  if (posterUrl !== current.posterUrl) {
    patch.posterUrl = posterUrl as unknown as string;
  }

  const backdropUrl = toOptionalText(values.backdropUrl);
  if (backdropUrl !== current.backdropUrl) {
    patch.backdropUrl = backdropUrl as unknown as string;
  }

  const trailerUrl = toOptionalText(values.trailerUrl);
  if (trailerUrl !== current.trailerUrl) {
    patch.trailerUrl = trailerUrl as unknown as string;
  }

  if (!arraysEqual(values.genres, current.genres)) {
    patch.genres = values.genres;
  }

  const directors = parseNameList(values.directorNames);
  if (!arraysEqual(directors, current.directorNames)) {
    patch.directorNames = directors;
  }

  const cast = parseNameList(values.castNames);
  if (!arraysEqual(cast, current.castNames)) {
    patch.castNames = cast;
  }

  const tmdbId = toOptionalPositiveInt(values.tmdbId);
  if (tmdbId !== current.tmdbId) patch.tmdbId = tmdbId;

  if (values.isFeatured !== current.isFeatured) {
    patch.isFeatured = values.isFeatured;
  }

  return patch;
}

const PUBLISH_FIELD_LABELS: Record<string, string> = {
  durationMinutes: tKey('Duration (minutes)', 'admin'),
  releaseDate: tKey('Release date', 'admin'),
  ageRating: tKey('Age rating', 'admin'),
  posterUrl: tKey('Poster URL', 'admin'),
  versions: tKey('At least one active movie version', 'admin'),
};

export function getPublishFieldLabel(field: string): string {
  return PUBLISH_FIELD_LABELS[field] ?? field;
}

export function extractMissingPublishFields(errors: readonly { field?: string }[]): {
  formFields: ('durationMinutes' | 'releaseDate' | 'ageRating' | 'posterUrl')[];
  missingVersions: boolean;
  labels: string[];
} {
  const seen = new Set<string>();
  const formFields: ('durationMinutes' | 'releaseDate' | 'ageRating' | 'posterUrl')[] = [];
  let missingVersions = false;
  const labels: string[] = [];

  for (const item of errors) {
    const field = item.field;
    if (!field || seen.has(field)) continue;
    seen.add(field);
    labels.push(getPublishFieldLabel(field));
    if (
      field === 'durationMinutes' ||
      field === 'releaseDate' ||
      field === 'ageRating' ||
      field === 'posterUrl'
    ) {
      formFields.push(field);
    } else if (field === 'versions') {
      missingVersions = true;
    }
  }

  return { formFields, missingVersions, labels };
}
