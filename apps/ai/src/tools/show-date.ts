import { z } from 'zod';
import { vietnamDate } from './format-time';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Providers tell the model their own UTC date, so the common days are worked out here. */
export const showDateInput = z
  .union([z.enum(['today', 'tomorrow']), z.iso.date()])
  .describe(
    '"today", "tomorrow", or YYYY-MM-DD from the calendar for any other day. A show after midnight belongs to the evening before.',
  );

export function toShowDate(day: z.infer<typeof showDateInput>, now: Date): string {
  if (day === 'today') return vietnamDate(now);
  if (day === 'tomorrow') return vietnamDate(new Date(now.getTime() + DAY_MS));
  return day;
}
