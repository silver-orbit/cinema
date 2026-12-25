const DAY_MINUTES = 24 * 60;
const DAY_START = '05:00';

type TimeRange = { timeFrom?: string; timeTo?: string };

/** The day of the API starts at 05:00, so it refuses 00:00 to 12:00. Keeps the end that carries meaning. */
export function toTimeRange({ timeFrom, timeTo }: TimeRange): TimeRange {
  if (!timeFrom || !timeTo) return { timeFrom, timeTo };
  const end = minutesIntoDay(timeTo) || DAY_MINUTES;
  if (minutesIntoDay(timeFrom) < end) return { timeFrom, timeTo };
  return timeFrom < DAY_START ? { timeTo } : { timeFrom };
}

function minutesIntoDay(time: string): number {
  return (toMinutes(time) - toMinutes(DAY_START) + DAY_MINUTES) % DAY_MINUTES;
}

function toMinutes(time: string): number {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return hours * 60 + minutes;
}
