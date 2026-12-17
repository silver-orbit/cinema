/** A business day runs 05:00–05:00 in Vietnam, like the generated `show_date` column. */
export const BUSINESS_DAY_START_MINUTES = 5 * 60;
const DAY_MINUTES = 24 * 60;

/**
 * Minutes since the business day began for a local `HH:MM`, so 00:30 sorts after 23:00.
 * `end` maps 05:00 to the end of the day rather than its start.
 */
export function businessMinute(time: string, end = false): number {
  const [hours, minutes] = time.split(':').map(Number) as [number, number];
  const minute = (hours * 60 + minutes - BUSINESS_DAY_START_MINUTES + DAY_MINUTES) % DAY_MINUTES;
  return end && minute === 0 ? DAY_MINUTES : minute;
}
