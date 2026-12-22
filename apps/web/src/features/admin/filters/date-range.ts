import { isCalendarDate } from '@/lib/calendar-date';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';

/** Admin lists and reports allow at most 31 days between `from` and `to`, inclusive. */
export const MAX_RANGE_DAYS = 30;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 24 * 60 * 60 * 1000;

export const addCalendarDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

export const validCalendarDate = (value: string | null) =>
  value && isCalendarDate(value) ? value : undefined;

/** Default window: the last 7 business days. */
export function defaultDateRange(today = businessToday()) {
  return { from: addCalendarDays(today, -6), to: today };
}
