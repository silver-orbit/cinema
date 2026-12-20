import { AppException } from '@repo/backend';

export const MOVIE_ERROR_HTTP_STATUS = {
  'MOVIE.NOT_FOUND': 404,
  'MOVIE.SLUG_TAKEN': 409,
  'MOVIE.TMDB_TAKEN': 409,
  'MOVIE.INCOMPLETE': 422,
  'MOVIE.NOT_DRAFT': 422,
  'MOVIE.NOT_PUBLISHED': 422,
  'MOVIE.IN_USE': 409,
  'MOVIE.SCHEDULED': 409,
  'MOVIE_VERSION.NOT_FOUND': 404,
  'MOVIE_VERSION.DUPLICATE': 409,
  'MOVIE_VERSION.IN_USE': 409,
  'MOVIE_VERSION.LAST_ACTIVE': 409,
  'MOVIE_VERSION.SCHEDULED': 409,
  'MOVIE_IMPORT.NOT_FOUND': 404,
  'MOVIE_IMPORT.NOT_CONFIGURED': 503,
  'MOVIE_IMPORT.UNAVAILABLE': 503,
  'MOVIE_IMPORT.BAD_GATEWAY': 502,
  'MOVIE_IMPORT.TIMEOUT': 504,
} as const;
export type MovieErrorCode = keyof typeof MOVIE_ERROR_HTTP_STATUS;

export class MovieException extends AppException {
  constructor(
    readonly code: MovieErrorCode,
    message: string,
    /** Several fields when all of them need fixing, such as what blocks publishing. */
    field?: string | readonly string[],
    cause?: unknown,
  ) {
    const fields = field === undefined ? [] : typeof field === 'string' ? [field] : field;
    super(message, {
      details: fields.length ? fields.map((name) => ({ field: name, message, code })) : undefined,
      cause,
    });
  }
}
