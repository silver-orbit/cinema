import { ApiError } from '@/api/client';
import { i18n } from '@/i18n';

const MINUTE = 60;
const HOUR = 60 * MINUTE;

/** An error that is not an `ApiError` broke the answer after it started. */
export function chatErrorMessage(error: Error): string {
  if (!(error instanceof ApiError))
    return i18n.t('The answer was interrupted. Please try again.', { ns: 'public' });
  switch (error.status) {
    case 429:
      return limitMessage(error.retryAfterSeconds);
    case 503:
      return i18n.t('The assistant is not available right now. Please try again in a moment.', {
        ns: 'public',
      });
    case 401:
      return i18n.t('Your session has expired. Please sign in again.', { ns: 'public' });
    default:
      return i18n.t('Something went wrong. Please try again.', { ns: 'public' });
  }
}

function limitMessage(seconds: number | undefined): string {
  if (seconds === undefined)
    return i18n.t('You have reached the question limit. Please try again later.', { ns: 'public' });
  if (seconds <= MINUTE) {
    return i18n.t('Please wait {{count}} second before asking again.', {
      ns: 'public',
      count: seconds,
    });
  }
  if (seconds < HOUR) {
    return i18n.t('You have reached the question limit. Please try again in {{count}} minute.', {
      ns: 'public',
      count: Math.ceil(seconds / MINUTE),
    });
  }
  return i18n.t('You have reached the question limit. Please try again in {{count}} hour.', {
    ns: 'public',
    count: Math.ceil(seconds / HOUR),
  });
}
