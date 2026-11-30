import type { ErrorRequestHandler, RequestHandler, Response } from 'express';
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
import type { ExceptionDetail } from '../errors/app.exception';

type BodyParserError = Error & { type?: string };
type PgError = Error & { code?: string };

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

  const type = (err as BodyParserError)?.type;
  if (type === 'entity.too.large') return new PayloadTooLargeException();
  if (type === 'entity.parse.failed')
    return new BadRequestException({ message: 'Malformed JSON body' });

  // Unique violation that a module did not turn into its own exception.
  if ((err as PgError)?.code === '23505')
    return new ConflictException({ message: 'Resource already exists' });

  return new InternalException({ cause: err });
}

function setRetryAfter(res: Response, exception: AppException) {
  const seconds = (exception as { retryAfterSeconds?: unknown }).retryAfterSeconds;
  if (typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0) {
    res.setHeader('Retry-After', String(Math.ceil(seconds)));
  }
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new ResourceNotFoundException({ message: 'Route not found' }));
};

type ErrorResponseConstructor = new (
  code: string,
  message: string,
  details: ExceptionDetail[] | undefined,
  requestId: string,
) => object;

export function createErrorHandler(
  ErrorResponse: ErrorResponseConstructor,
  moduleStatuses: Readonly<Record<string, number>> = {},
): ErrorRequestHandler {
  const statuses: Readonly<Record<string, number>> = {
    ...moduleStatuses,
    ...COMMON_ERROR_HTTP_STATUS,
  };

  return (err, req, res, _next) => {
    const exception = toAppException(err);
    const status = Object.hasOwn(statuses, exception.code) ? statuses[exception.code] : 500;

    if (status >= 500) req.log.error({ err }, 'unhandled error');

    setRetryAfter(res, exception);
    res
      .status(status)
      .json(
        new ErrorResponse(exception.code, exception.message, exception.details, String(req.id)),
      );
  };
}
