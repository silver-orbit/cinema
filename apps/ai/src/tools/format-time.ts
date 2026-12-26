const dateTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Ho_Chi_Minh',
  dateStyle: 'short',
  timeStyle: 'short',
});

const date = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Ho_Chi_Minh',
  dateStyle: 'short',
});

/** The date in Vietnam as `2026-12-25`. */
export function vietnamDate(at: Date): string {
  return date.format(at);
}

/** `2026-12-25T12:20:00.000Z` becomes `2026-12-25 19:20`. */
export function formatVietnamTime(iso: string): string {
  return dateTime.format(new Date(iso));
}
