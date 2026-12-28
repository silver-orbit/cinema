import { vietnamDate } from '@/tools/format-time';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS: [RegExp, day: number][] = [
  [/chủ nhật|\bCN\b|sunday/i, 0],
  [/thứ (hai|2)|monday/i, 1],
  [/thứ (ba|3)|tuesday/i, 2],
  [/thứ (tư|4)|wednesday/i, 3],
  [/thứ (năm|5)|thursday/i, 4],
  [/thứ (sáu|6)|friday/i, 5],
  [/thứ (bảy|bẩy|7)|saturday/i, 6],
];
const TODAY =
  /hôm nay|tối nay|sáng nay|chiều nay|trưa nay|đêm nay|giờ này|bây giờ|right now|오늘|today|tonight|this (evening|afternoon)/i;
const TOMORROW = /ngày mai|sáng mai|tối mai|chiều mai|trưa mai|내일|tomorrow/i;
const WEEKEND = /cuối tuần|weekend/i;
const NUMBERS = /\b(\d{1,2})[/\-\u2011](\d{1,2})\b|\b(\d{1,2}) tháng (\d{1,2})\b/g;
const MONTH_NAMES = /\b(?:(dec\w*|jan\w*) (\d{1,2})|(\d{1,2}) (dec\w*|jan\w*))\b/gi;

/** The dates that a text names, as `2026-12-25`. */
export function daysIn(text: string, now: Date): Set<string> {
  const week = Array.from({ length: 7 }, (_, index) =>
    vietnamDate(new Date(now.getTime() + index * DAY_MS)),
  );
  const weekdayOf = (date: string) => new Date(date).getUTCDay();
  const dates = new Set<string>();
  if (TODAY.test(text)) dates.add(week[0]!);
  if (TOMORROW.test(text)) dates.add(week[1]!);
  if (WEEKEND.test(text)) {
    week.filter((date) => [0, 6].includes(weekdayOf(date))).forEach((date) => dates.add(date));
  }
  for (const [name, day] of WEEKDAYS) {
    if (name.test(text)) dates.add(week.find((date) => weekdayOf(date) === day)!);
  }
  for (const [, d1, m1, d2, m2] of text.matchAll(NUMBERS)) {
    dates.add(toDate(Number(d1 ?? d2), Number(m1 ?? m2)));
  }
  for (const [, m1, d1, d2, m2] of text.matchAll(MONTH_NAMES)) {
    dates.add(toDate(Number(d1 ?? d2), /^dec/i.test((m1 ?? m2)!) ? 12 : 1));
  }
  return dates;
}

/** The fixed week runs from the end of December into January. */
function toDate(day: number, month: number): string {
  const year = month === 12 ? 2026 : 2027;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
