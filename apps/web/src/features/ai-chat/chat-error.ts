import { ApiError } from '@/api/client';
import { getAppLanguage, i18n } from '@/i18n';

const MINUTE = 60;
const HOUR = 60 * MINUTE;

/** An error that is not an `ApiError` broke the answer after it started. */
export function chatErrorMessage(error: Error): string {
  if (!(error instanceof ApiError)) {
    return i18n.t('The answer was interrupted. Please try again.', { ns: 'public' });
  }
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
      return i18n.t('Something went wrong. Please try again.', { ns: 'common' });
  }
}

function limitMessage(seconds: number | undefined): string {
  if (seconds === undefined) {
    return i18n.t('You have reached the question limit. Please try again later.', { ns: 'public' });
  }
  if (seconds <= MINUTE) {
    return i18n.t('Please wait {{wait}} before asking again.', {
      ns: 'public',
      wait: count(seconds, 'second'),
    });
  }
  const wait =
    seconds < HOUR
      ? count(Math.ceil(seconds / MINUTE), 'minute')
      : count(Math.ceil(seconds / HOUR), 'hour');
  return i18n.t('You have reached the question limit. Please try again in {{wait}}.', {
    ns: 'public',
    wait,
  });
}

function count(value: number, unit: 'second' | 'minute' | 'hour'): string {
  return new Intl.NumberFormat(getAppLanguage(), {
    style: 'unit',
    unit,
    unitDisplay: 'long',
  }).format(value);
}
