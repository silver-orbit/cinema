import { ApiError } from '@/api/client';

const MINUTE = 60;
const HOUR = 60 * MINUTE;

/** An error that is not an `ApiError` broke the answer after it started. */
export function chatErrorMessage(error: Error): string {
  if (!(error instanceof ApiError)) return 'The answer was interrupted. Please try again.';
  switch (error.status) {
    case 429:
      return limitMessage(error.retryAfterSeconds);
    case 503:
      return 'The assistant is not available right now. Please try again in a moment.';
    case 401:
      return 'Your session has expired. Please sign in again.';
    default:
      return 'Something went wrong. Please try again.';
  }
}

function limitMessage(seconds: number | undefined): string {
  if (seconds === undefined) return 'You have reached the question limit. Please try again later.';
  if (seconds <= MINUTE) return `Please wait ${count(seconds, 'second')} before asking again.`;
  const wait =
    seconds < HOUR
      ? count(Math.ceil(seconds / MINUTE), 'minute')
      : count(Math.ceil(seconds / HOUR), 'hour');
  return `You have reached the question limit. Please try again in ${wait}.`;
}

function count(value: number, unit: 'second' | 'minute' | 'hour'): string {
  return new Intl.NumberFormat('en', { style: 'unit', unit, unitDisplay: 'long' }).format(value);
}
