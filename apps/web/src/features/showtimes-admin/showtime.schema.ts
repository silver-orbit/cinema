import { z } from 'zod';
import type { ShowtimeAdmin, UpdateShowtimeRequest } from '@/api/generated/model';
import { tKey } from '@/i18n';
import { isCalendarDate } from '@/lib/calendar-date';

const TIME_ZONE = 'Asia/Ho_Chi_Minh';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const SALES_OPEN_RE = /^(\d{4}-\d{2}-\d{2})T(([01]\d|2[0-3]):[0-5]\d)$/;

export { isCalendarDate };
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

/** Shows an ISO instant as 'YYYY-MM-DD' in Vietnam time, for `date` inputs. */
export const toVnDate = (iso: string) => vietnamDate.format(new Date(iso));

/** Shows an ISO instant as 'HH:mm' in Vietnam time, for `time` inputs. */
export const toVnTime = (iso: string) => vietnamTime.format(new Date(iso));

/** Turns 'YYYY-MM-DD' and 'HH:mm' in Vietnam time into ISO with an explicit +07:00 offset. */
export const vnLocalToIso = (date: string, time: string) => `${date}T${time}:00+07:00`;

export const showtimeFormSchema = z
  .object({
    cinemaId: z.string().min(1, tKey('Select a cinema', 'admin')),
    roomId: z.string().min(1, tKey('Select a room', 'admin')),
    movieId: z.string().min(1, tKey('Select a movie', 'admin')),
    movieVersionId: z.string().min(1, tKey('Select a version', 'admin')),
    date: z
      .string()
      .regex(DATE_RE, tKey('Pick a date', 'admin'))
      .refine(isCalendarDate, tKey('Pick a valid date', 'admin')),
    time: z
      .string()
      .regex(TIME_RE, tKey('Pick a start time', 'admin'))
      .refine((t) => Number(t.slice(3)) % 5 === 0, tKey('Start on a 5-minute mark', 'admin')),
    prerollMinutes: z
      .number()
      .int(tKey('Whole minutes only', 'admin'))
      .min(0, tKey('At least 0 minutes', 'admin'))
      .max(MAX_PREROLL_MINUTES, tKey('At most 30 minutes', 'admin')),
    /** datetime-local value 'YYYY-MM-DDTHH:mm', empty = server default at publish. */
    salesOpen: z.string(),
  })
  .superRefine((values, ctx) => {
    if (!values.salesOpen) return;
    const match = SALES_OPEN_RE.exec(values.salesOpen);
    if (!match || !isCalendarDate(match[1])) {
      ctx.addIssue({
        code: 'custom',
        path: ['salesOpen'],
        message: tKey('Pick a date and time', 'admin'),
      });
      return;
    }
    const [, d, t] = match;
    const opens = new Date(vnLocalToIso(d, t));
    const starts = new Date(vnLocalToIso(values.date, values.time));
    if (!Number.isNaN(opens.getTime()) && opens >= starts) {
      ctx.addIssue({
        code: 'custom',
        path: ['salesOpen'],
        message: tKey('Sales must open before the screening starts', 'admin'),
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
