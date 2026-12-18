import { AppException } from '@repo/backend';

export const CONCESSION_ERROR_CODE = {
  NOT_FOUND: 'CONCESSION.NOT_FOUND',
  CODE_TAKEN: 'CONCESSION.CODE_TAKEN',
  IN_USE: 'CONCESSION.IN_USE',
  CINEMA_CLOSED: 'CONCESSION.CINEMA_CLOSED',
} as const;

export type ConcessionErrorCode =
  (typeof CONCESSION_ERROR_CODE)[keyof typeof CONCESSION_ERROR_CODE];

export const CONCESSION_ERROR_HTTP_STATUS: Record<ConcessionErrorCode, number> = {
  [CONCESSION_ERROR_CODE.NOT_FOUND]: 404,
  [CONCESSION_ERROR_CODE.CODE_TAKEN]: 409,
  [CONCESSION_ERROR_CODE.IN_USE]: 409,
  [CONCESSION_ERROR_CODE.CINEMA_CLOSED]: 422,
};

export class ConcessionException extends AppException {
  constructor(
    readonly code: ConcessionErrorCode,
    message: string,
    field?: string,
    cause?: unknown,
  ) {
    super(message, { details: field ? [{ field, message, code }] : undefined, cause });
  }
}
