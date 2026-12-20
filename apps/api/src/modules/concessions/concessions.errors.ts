import { AppException } from '@repo/backend';

export const CONCESSION_ERROR_HTTP_STATUS = {
  'CONCESSION.NOT_FOUND': 404,
  'CONCESSION.CODE_TAKEN': 409,
  'CONCESSION.IN_USE': 409,
  'CONCESSION.CINEMA_CLOSED': 422,
} as const;
export type ConcessionErrorCode = keyof typeof CONCESSION_ERROR_HTTP_STATUS;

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
