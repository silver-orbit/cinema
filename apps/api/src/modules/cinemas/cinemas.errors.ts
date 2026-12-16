import { AppException } from '@repo/backend';

export const CINEMA_ERROR_CODE = {
  NOT_FOUND: 'CINEMA.NOT_FOUND',
  SLUG_TAKEN: 'CINEMA.SLUG_TAKEN',
  IN_USE: 'CINEMA.IN_USE',
  SCHEDULED: 'CINEMA.SCHEDULED',
  CLOSED: 'CINEMA.CLOSED',
  INVALID_STATUS_TRANSITION: 'CINEMA.INVALID_STATUS_TRANSITION',
  NOT_DRAFT: 'CINEMA.NOT_DRAFT',
} as const;

export type CinemaErrorCode = (typeof CINEMA_ERROR_CODE)[keyof typeof CINEMA_ERROR_CODE];

export const CINEMA_ERROR_HTTP_STATUS: Record<CinemaErrorCode, number> = {
  [CINEMA_ERROR_CODE.NOT_FOUND]: 404,
  [CINEMA_ERROR_CODE.SLUG_TAKEN]: 409,
  [CINEMA_ERROR_CODE.IN_USE]: 409,
  [CINEMA_ERROR_CODE.SCHEDULED]: 409,
  [CINEMA_ERROR_CODE.CLOSED]: 422,
  [CINEMA_ERROR_CODE.INVALID_STATUS_TRANSITION]: 422,
  [CINEMA_ERROR_CODE.NOT_DRAFT]: 422,
};

export class CinemaException extends AppException {
  constructor(
    readonly code: CinemaErrorCode,
    message: string,
    field?: string,
    cause?: unknown,
  ) {
    super(message, { details: field ? [{ field, message, code }] : undefined, cause });
  }
}
