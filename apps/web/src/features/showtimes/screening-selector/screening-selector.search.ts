import { DIMENSIONS, EXPERIENCES, type Dimension, type Experience } from '@repo/contracts';
import { tKey } from '@/i18n';

const TIME_ZONE = 'Asia/Ho_Chi_Minh';
/** Business days run 05:00 to 05:00 Vietnam time. */
const CUTOFF_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const vietnamDate = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Vietnam business date (YYYY-MM-DD) of `now`; before 05:00 belongs to the previous day. */
export function businessToday(now = new Date()): string {
  const parts = vietnamDate.formatToParts(new Date(now.getTime() - CUTOFF_MS));
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** `count` consecutive YYYY-MM-DD dates starting at `start`. */
export function dayTabs(start: string, count: number): string[] {
  const base = Date.parse(`${start}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) =>
    new Date(base + i * DAY_MS).toISOString().slice(0, 10),
  );
}

/** Time-of-day presets; `from` inclusive, `to` exclusive within the business day. */
export const TIME_PRESETS = {
  morning: { label: tKey('Morning (before 12:00)', 'public'), timeFrom: '05:00', timeTo: '12:00' },
  afternoon: {
    label: tKey('Afternoon (12:00–17:00)', 'public'),
    timeFrom: '12:00',
    timeTo: '17:00',
  },
  evening: { label: tKey('Evening (17:00–22:00)', 'public'), timeFrom: '17:00', timeTo: '22:00' },
  /** Crosses midnight: 22:00 until the 05:00 business-day cutoff. */
  late: { label: tKey('Late night (after 22:00)', 'public'), timeFrom: '22:00', timeTo: '05:00' },
} as const;

export type TimePreset = keyof typeof TIME_PRESETS;

export type ScreeningFilters = {
  /** Selected day tab; must be one of `validDates`. Undefined = first tab. */
  date?: string;
  /** Cinema id, only meaningful when the selector is not bound to a cinema. */
  cinema?: string;
  dimension?: Dimension;
  experience?: Experience;
  /** Time-of-day preset; only parsed when the selector enables the time filter. */
  time?: TimePreset;
};

export function parseScreeningParams(
  params: URLSearchParams,
  validDates: string[],
  {
    cinemaFilter = true,
    formatFilter = true,
    timeFilter = false,
  }: { cinemaFilter?: boolean; formatFilter?: boolean; timeFilter?: boolean } = {},
): ScreeningFilters {
  const date = params.get('date');
  const cinema = params.get('cinema');
  const dimension = params.get('dimension');
  const experience = params.get('experience');
  const time = params.get('time');
  return {
    date: date && DATE_RE.test(date) && validDates.includes(date) ? date : undefined,
    cinema: cinemaFilter && cinema && UUID_RE.test(cinema) ? cinema : undefined,
    dimension:
      formatFilter && DIMENSIONS.includes(dimension as Dimension)
        ? (dimension as Dimension)
        : undefined,
    experience:
      formatFilter && EXPERIENCES.includes(experience as Experience)
        ? (experience as Experience)
        : undefined,
    time: timeFilter && time && time in TIME_PRESETS ? (time as TimePreset) : undefined,
  };
}

/** Merges the selector keys into `base`, preserving unrelated search params. */
export function serializeScreeningParams(
  filters: ScreeningFilters,
  base: URLSearchParams = new URLSearchParams(),
): URLSearchParams {
  const params = new URLSearchParams(base);
  const set = (key: string, value: string | undefined) => {
    if (value === undefined) params.delete(key);
    else params.set(key, value);
  };
  set('date', filters.date);
  set('cinema', filters.cinema);
  set('dimension', filters.dimension);
  set('experience', filters.experience);
  set('time', filters.time);
  return params;
}
