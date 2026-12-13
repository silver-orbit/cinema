import { ErrorResponse } from '@repo/contracts';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import {
  AppException,
  BadRequestException,
  ConflictException,
  COMMON_ERROR_HTTP_STATUS,
  UnprocessableEntityException,
  InternalException,
  PayloadTooLargeException,
  ResourceNotFoundException,
  ValidationException,
} from '../errors';

/** Turns anything thrown into an AppException; unknown errors become InternalException. */
function toAppException(err: unknown): AppException {
  if (err instanceof AppException) return err;

  if (err instanceof ZodError) {
    return new ValidationException({
      details: err.issues.map((issue) => ({
        field: issue.path.join('.') || undefined,
        message: issue.message,
        code: issue.code,
      })),
    });
  }

  // express.json() marks its errors with `type`.
  if (err instanceof Error && 'type' in err) {
    if (err.type === 'entity.too.large') return new PayloadTooLargeException();
    if (err.type === 'entity.parse.failed') {
      return new BadRequestException({ message: 'Malformed JSON body' });
    }
  }

  // A Postgres error a module did not turn into its own exception. The original stays in `cause`
  // for the log; the client never sees the SQL, table or constraint.
  if (err instanceof Error && 'code' in err && typeof err.code === 'string') {
    const toClientError = PG_ERRORS.get(err.code);
    if (toClientError) return toClientError(err);
  }

  return new InternalException({ cause: err });
}

/** SQLSTATE codes mapped to client errors; anything else stays a 500. */
export const PG_ERROR_CODE = {
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  CHECK_VIOLATION: '23514',
  NOT_NULL_VIOLATION: '23502',
  INVALID_TEXT_REPRESENTATION: '22P02',
} as const;
const PG_ERRORS = new Map<string, (cause: Error) => AppException>([
  [
    PG_ERROR_CODE.UNIQUE_VIOLATION,
    (cause) => new ConflictException({ message: 'Resource already exists', cause }),
  ],
  [
    PG_ERROR_CODE.FOREIGN_KEY_VIOLATION,
    (cause) =>
      new ConflictException({ message: 'Related resource missing or still in use', cause }),
  ],
  [
    PG_ERROR_CODE.CHECK_VIOLATION,
    (cause) => new UnprocessableEntityException({ message: 'Value not allowed', cause }),
  ],
  [
    PG_ERROR_CODE.NOT_NULL_VIOLATION,
    (cause) => new UnprocessableEntityException({ message: 'Missing required value', cause }),
  ],
  [
    PG_ERROR_CODE.INVALID_TEXT_REPRESENTATION,
    (cause) => new BadRequestException({ message: 'Malformed value', cause }),
  ],
]);

/** What to log of a Postgres error: no message or detail, they can hold row values. */
function pgErrorFields(err: unknown) {
  const { code, constraint, table, column } = err as Record<string, unknown>;
  return { code, constraint, table, column };
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new ResourceNotFoundException({ message: 'Route not found' }));
};

export function createErrorHandler(
  moduleStatuses: Readonly<Record<string, number>> = {},
): ErrorRequestHandler {
  // Common codes win, so a module cannot remap them.
  const statuses = new Map(Object.entries({ ...moduleStatuses, ...COMMON_ERROR_HTTP_STATUS }));

  return (err, req, res, _next) => {
    const exception = toAppException(err);
    const status = statuses.get(exception.code) ?? 500;

    if (status >= 500) req.log.error({ err }, 'unhandled error');
    else if (exception !== err && exception.cause) {
      req.log.warn({ pg: pgErrorFields(err) }, 'database error');
    }

    const { retryAfterSeconds } = exception;
    if (retryAfterSeconds && retryAfterSeconds > 0) {
      res.setHeader('Retry-After', String(Math.ceil(retryAfterSeconds)));
    }
    res
      .status(status)
      .json(
        new ErrorResponse(exception.code, exception.message, exception.details, String(req.id)),
      );
  };
}
