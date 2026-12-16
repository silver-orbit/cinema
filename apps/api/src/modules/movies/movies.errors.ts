import { AppException } from '@repo/backend';

export const MOVIE_ERROR_CODE = {
  NOT_FOUND: 'MOVIE.NOT_FOUND',
  SLUG_TAKEN: 'MOVIE.SLUG_TAKEN',
  TMDB_TAKEN: 'MOVIE.TMDB_TAKEN',
  INCOMPLETE: 'MOVIE.INCOMPLETE',
  NOT_DRAFT: 'MOVIE.NOT_DRAFT',
  IN_USE: 'MOVIE.IN_USE',
  SCHEDULED: 'MOVIE.SCHEDULED',
} as const;

export type MovieErrorCode = (typeof MOVIE_ERROR_CODE)[keyof typeof MOVIE_ERROR_CODE];

export const MOVIE_ERROR_HTTP_STATUS: Record<MovieErrorCode, number> = {
  [MOVIE_ERROR_CODE.NOT_FOUND]: 404,
  [MOVIE_ERROR_CODE.SLUG_TAKEN]: 409,
  [MOVIE_ERROR_CODE.TMDB_TAKEN]: 409,
  [MOVIE_ERROR_CODE.INCOMPLETE]: 422,
  [MOVIE_ERROR_CODE.NOT_DRAFT]: 422,
  [MOVIE_ERROR_CODE.IN_USE]: 409,
  [MOVIE_ERROR_CODE.SCHEDULED]: 409,
};

export class MovieException extends AppException {
  constructor(
    readonly code: MovieErrorCode,
    message: string,
    field?: string,
    cause?: unknown,
  ) {
    super(message, { details: field ? [{ field, message, code }] : undefined, cause });
  }
}
