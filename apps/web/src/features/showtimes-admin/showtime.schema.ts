import { z } from 'zod';
import type { ShowtimeAdmin, UpdateShowtimeRequest } from '@/api/generated/model';

const TIME_ZONE = 'Asia/Ho_Chi_Minh';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const SALES_OPEN_RE = /^(\d{4}-\d{2}-\d{2})T(([01]\d|2[0-3]):[0-5]\d)$/;

/** Strict 'YYYY-MM-DD' check: real calendar date (no rollovers) and year ≥ 1970. */
export function isCalendarDate(d: string): boolean {
  if (!DATE_RE.test(d) || Number(d.slice(0, 4)) < 1970) return false;
  const parsed = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === d;
}
export const MAX_PREROLL_MINUTES = 30;

const vietnamDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const vietnamTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** ISO instant → 'YYYY-MM-DD' in Vietnam time, for `date` inputs. */
export const toVnDate = (iso: string) => vietnamDate.format(new Date(iso));

/** ISO instant → 'HH:mm' in Vietnam time, for `time` inputs. */
export const toVnTime = (iso: string) => vietnamTime.format(new Date(iso));

/** 'YYYY-MM-DD' + 'HH:mm' in Vietnam time → ISO with an explicit +07:00 offset. */
export const vnLocalToIso = (date: string, time: string) => `${date}T${time}:00+07:00`;

export const showtimeFormSchema = z
  .object({
    cinemaId: z.string().min(1, 'Select a cinema'),
    roomId: z.string().min(1, 'Select a room'),
    movieId: z.string().min(1, 'Select a movie'),
    movieVersionId: z.string().min(1, 'Select a version'),
    date: z.string().regex(DATE_RE, 'Pick a date').refine(isCalendarDate, 'Pick a valid date'),
    time: z
      .string()
      .regex(TIME_RE, 'Pick a start time')
      .refine((t) => Number(t.slice(3)) % 5 === 0, 'Start on a 5-minute mark'),
    prerollMinutes: z
      .number()
      .int('Whole minutes only')
      .min(0, 'At least 0 minutes')
      .max(MAX_PREROLL_MINUTES, `At most ${MAX_PREROLL_MINUTES} minutes`),
    /** datetime-local value 'YYYY-MM-DDTHH:mm', empty = server default at publish. */
    salesOpen: z.string(),
  })
  .superRefine((values, ctx) => {
    if (!values.salesOpen) return;
    const match = SALES_OPEN_RE.exec(values.salesOpen);
    if (!match || !isCalendarDate(match[1])) {
      ctx.addIssue({ code: 'custom', path: ['salesOpen'], message: 'Pick a date and time' });
      return;
    }
    const [, d, t] = match;
    const opens = new Date(vnLocalToIso(d, t));
    const starts = new Date(vnLocalToIso(values.date, values.time));
    if (!Number.isNaN(opens.getTime()) && opens >= starts) {
      ctx.addIssue({
        code: 'custom',
        path: ['salesOpen'],
        message: 'Sales must open before the screening starts',
      });
    }
  });

export type ShowtimeFormValues = z.infer<typeof showtimeFormSchema>;

export function showtimeFormDefaults(
  showtime?: ShowtimeAdmin,
  lockedCinemaId?: string,
): ShowtimeFormValues {
  if (!showtime) {
    return {
      cinemaId: lockedCinemaId ?? '',
      roomId: '',
      movieId: '',
      movieVersionId: '',
      date: '',
      time: '',
      prerollMinutes: 10,
      salesOpen: '',
    };
  }
  return {
    cinemaId: showtime.cinemaId,
    roomId: showtime.roomId,
    movieId: showtime.movieId,
    movieVersionId: showtime.movieVersionId,
    date: toVnDate(showtime.startAt),
    time: toVnTime(showtime.startAt),
    prerollMinutes: showtime.prerollMinutes,
    salesOpen: showtime.salesOpenAt
      ? `${toVnDate(showtime.salesOpenAt)}T${toVnTime(showtime.salesOpenAt)}`
      : '',
  };
}

const salesOpenIso = (value: string) => {
  if (!value) return null;
  const match = SALES_OPEN_RE.exec(value);
  return match && isCalendarDate(match[1]) ? vnLocalToIso(match[1], match[2]) : null;
};

/** PATCH body holding only the fields that differ from the original screening. */
export function diffShowtime(
  original: ShowtimeAdmin,
  values: ShowtimeFormValues,
): UpdateShowtimeRequest {
  const patch: UpdateShowtimeRequest = {};
  if (values.roomId !== original.roomId) patch.roomId = values.roomId;
  if (values.movieVersionId !== original.movieVersionId) {
    patch.movieVersionId = values.movieVersionId;
  }
  const startAt = vnLocalToIso(values.date, values.time);
  if (Date.parse(startAt) !== Date.parse(original.startAt)) patch.startAt = startAt;
  if (values.prerollMinutes !== original.prerollMinutes) {
    patch.prerollMinutes = values.prerollMinutes;
  }
  const nextSalesOpen = salesOpenIso(values.salesOpen);
  const prevSalesOpen = original.salesOpenAt;
  const changed =
    (nextSalesOpen === null) !== (prevSalesOpen === null) ||
    (nextSalesOpen !== null &&
      prevSalesOpen !== null &&
      new Date(nextSalesOpen).getTime() !== new Date(prevSalesOpen).getTime());
  if (changed) patch.salesOpenAt = nextSalesOpen;
  return patch;
}
