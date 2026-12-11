import { COMMON_ERROR_CODE } from '@repo/contracts';
import { ApiError } from './client';

// User-facing text per API error code (docs/architecture/api-contract.md).
// Modules add their codes here, for example 'USER.NOT_FOUND'.
const MESSAGES: Record<string, string> = {
  NETWORK_ERROR: 'Cannot reach the server. Check your connection and try again.',
  [COMMON_ERROR_CODE.VALIDATION]: 'Some fields are invalid.',
  [COMMON_ERROR_CODE.UNAUTHORIZED]: 'Please sign in to continue.',
  [COMMON_ERROR_CODE.FORBIDDEN]: 'You do not have permission to do this.',
  [COMMON_ERROR_CODE.NOT_FOUND]: 'We could not find what you were looking for.',
  [COMMON_ERROR_CODE.CONFLICT]: 'This was changed by someone else. Reload and try again.',
  [COMMON_ERROR_CODE.PAYLOAD_TOO_LARGE]: 'The data you sent is too large.',
  [COMMON_ERROR_CODE.TOO_MANY_REQUESTS]: 'Too many requests. Wait a moment and try again.',
  [COMMON_ERROR_CODE.SERVICE_UNAVAILABLE]:
    'The service is temporarily unavailable. Please try again later.',
  'AUTH.OTP_INVALID': 'The code is invalid or expired. Please try again.',
  'AUTH.OTP_ATTEMPTS_EXCEEDED': 'Too many incorrect attempts. Request a new code and try again.',
};

const FALLBACK = 'Something went wrong. Please try again.';

/** Message to show the user for any error thrown by a query or mutation. */
export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (
      (error.status === 429 || error.code === COMMON_ERROR_CODE.TOO_MANY_REQUESTS) &&
      error.retryAfterSeconds !== undefined
    ) {
      const unit = error.retryAfterSeconds === 1 ? 'second' : 'seconds';
      return `Too many requests. Try again in ${error.retryAfterSeconds} ${unit}.`;
    }
    return MESSAGES[error.code] ?? FALLBACK;
  }
  return FALLBACK;
}

/** Field errors of a VALIDATION response as `{ field: message }`, ready for a form. */
export function toFieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError)) return {};

  const fields: Record<string, string> = {};
  for (const detail of error.errors) {
    if (detail.field && !(detail.field in fields)) fields[detail.field] = detail.message;
  }
  return fields;
}
