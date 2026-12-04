export type ExceptionDetail = {
  readonly field?: string;
  readonly message: string;
  readonly code?: string;
};

export type AppExceptionOptions = {
  readonly message?: string;
  readonly details?: ExceptionDetail[];
  readonly cause?: unknown;
  /** Sent as the Retry-After header (used with 429 and 503). */
  readonly retryAfterSeconds?: number;
};

/** Base class for every expected error. The error handler maps `code` to an HTTP status. */
export abstract class AppException extends Error {
  abstract readonly code: string;
  readonly details?: ExceptionDetail[];
  readonly retryAfterSeconds?: number;

  constructor(
    message: string,
    { details, cause, retryAfterSeconds }: Omit<AppExceptionOptions, 'message'> = {},
  ) {
    super(message, { cause });
    this.name = new.target.name;
    this.details = details;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
