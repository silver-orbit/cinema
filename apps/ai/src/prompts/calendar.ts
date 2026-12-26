const DAY_MS = 24 * 60 * 60 * 1000;
const timeZone = 'Asia/Ho_Chi_Minh';

const isoDate = new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short' });
const isoTime = new Intl.DateTimeFormat('sv-SE', { timeZone, timeStyle: 'short' });
const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long' });

/** Models miscount weekdays, so the next seven days are spelled out. */
export function describeCalendar(now: Date): string {
  const days = Array.from({ length: 7 }, (_, index) => new Date(now.getTime() + index * DAY_MS));
  const names = days.map((day) => `${weekday.format(day)} ${isoDate.format(day)}`);
  return `In Vietnam it is ${names[0]}, ${isoTime.format(now)}. Next days: ${names.slice(1).join(', ')}. This is the only clock that counts.`;
}
