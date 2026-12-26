const DAY_MS = 24 * 60 * 60 * 1000;
const timeZone = 'Asia/Ho_Chi_Minh';
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const isoDate = new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short' });
const isoTime = new Intl.DateTimeFormat('sv-SE', { timeZone, timeStyle: 'short' });
const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long' });

/** Models miscount weekdays and weeks, so the days until the end of next week are spelled out. */
export function describeCalendar(now: Date): string {
  const daysLeft = 7 - WEEKDAYS.indexOf(weekday.format(now));
  const days = Array.from({ length: daysLeft + 7 }, (_, index) => {
    const day = new Date(now.getTime() + index * DAY_MS);
    return `${weekday.format(day)} ${isoDate.format(day)}`;
  });
  const [today, ...thisWeek] = days.slice(0, daysLeft);
  const rest = thisWeek.length > 0 ? `Rest of this week: ${thisWeek.join(', ')}. ` : '';
  const nextWeek = days.slice(daysLeft).join(', ');
  return `In Vietnam it is ${today}, ${isoTime.format(now)}. ${rest}Next week: ${nextWeek}. This is the only clock that counts.`;
}
