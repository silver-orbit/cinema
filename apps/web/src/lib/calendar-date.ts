const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Strict 'YYYY-MM-DD' check: real calendar date (no rollovers) and year ≥ 1970. */
export function isCalendarDate(d: string): boolean {
  if (!DATE_RE.test(d) || Number(d.slice(0, 4)) < 1970) return false;
  const parsed = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === d;
}
