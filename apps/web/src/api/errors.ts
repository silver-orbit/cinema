import { ApiError } from './client';

// User-facing text per API error code (docs/architecture/api-contract.md).
// Modules add their codes here, for example 'USER.NOT_FOUND'.
const MESSAGES: Record<string, string> = {
  NETWORK_ERROR: 'Cannot reach the server. Check your connection and try again.',
  VALIDATION: 'Some fields are invalid.',
  UNAUTHORIZED: 'Please sign in to continue.',
  FORBIDDEN: 'You do not have permission to do this.',
  NOT_FOUND: 'We could not find what you were looking for.',
  CONFLICT: 'This was changed by someone else. Reload and try again.',
  PAYLOAD_TOO_LARGE: 'The data you sent is too large.',
  TOO_MANY_REQUESTS: 'Too many requests. Wait a moment and try again.',
};

const FALLBACK = 'Something went wrong. Please try again.';

/** Message to show the user for any error thrown by a query or mutation. */
export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return MESSAGES[error.code] ?? FALLBACK;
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
