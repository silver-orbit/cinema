import { APICallError, RetryError } from 'ai';

/** The raw error holds the whole conversation, which must stay out of the log. */
export function describeError(error: unknown) {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  return {
    reason: cause instanceof Error ? cause.name : 'unknown',
    status: APICallError.isInstance(cause) ? cause.statusCode : undefined,
  };
}
