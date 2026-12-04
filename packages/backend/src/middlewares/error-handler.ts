import { ErrorResponse } from '@repo/contracts';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import {
  AppException,
  BadRequestException,
  ConflictException,
  COMMON_ERROR_HTTP_STATUS,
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

  // Postgres unique violation that a module did not turn into its own exception.
  if (err instanceof Error && 'code' in err && err.code === '23505') {
    return new ConflictException({ message: 'Resource already exists' });
  }

  return new InternalException({ cause: err });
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
