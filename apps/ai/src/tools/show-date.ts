import { z } from 'zod';
import { vietnamDate } from './format-time';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const DAY_START_MS = 5 * HOUR_MS;

/** Providers tell the model their own UTC date, so the common days are worked out here. */
export const showDateInput = z
  .union([z.enum(['today', 'tomorrow']), z.iso.date()])
  .describe(
    '"today", "tomorrow", or YYYY-MM-DD from the calendar for any other day. A show after midnight belongs to the evening before.',
  );

/** Forces a choice, since a model that must name a day guesses today. */
export const nearestOrShowDateInput = z
  .union([z.literal('nearest'), showDateInput])
  .describe(
    '"nearest" when the customer names no day: the first day that has a match. Otherwise "today", "tomorrow", or YYYY-MM-DD from the calendar. A show after midnight belongs to the evening before.',
  );

/** A business day runs from 05:00 to 05:00, like `showDate` in the catalog. */
export function showDateOf(startAt: string): string {
  return vietnamDate(new Date(new Date(startAt).getTime() - DAY_START_MS));
}

export function toShowDate(day: z.infer<typeof showDateInput>, now: Date): string {
  if (day === 'today') return vietnamDate(now);
  if (day === 'tomorrow') return vietnamDate(new Date(now.getTime() + DAY_MS));
  return day;
}
