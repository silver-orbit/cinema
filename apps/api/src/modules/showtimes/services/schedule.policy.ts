import { BUSINESS_DAY_START_MINUTES, type Showtime } from '../model/showtimes.model';
import { ShowtimeException } from '../showtimes.errors';
import type { ScheduleRoom, ScheduleVersion } from './schedule.ports';

const MINUTE = 60_000;
export const SLOT_MINUTES = 5;
export const DEFAULT_PREROLL_MINUTES = 10;
export const MAX_PREROLL_MINUTES = 30;
export const CLEANING_MINUTES = 15;
export const SALES_GRACE_MINUTES = 15;

export function requireSchedule(room: ScheduleRoom, version: ScheduleVersion | undefined) {
  if (!room.active || !room.layoutId || !room.seatTypes.length)
    throw new ShowtimeException(
      'SHOWTIME.INVALID_ROOM',
      'An active cinema and room with a published layout and active seats are required',
      'roomId',
    );
  if (!version)
    throw new ShowtimeException('SHOWTIME.VERSION_NOT_FOUND', 'Movie version not found');
  if (!version.active || !version.published || version.durationMinutes === null)
    throw new ShowtimeException(
      'SHOWTIME.INVALID_VERSION',
      'A published movie with an active version is required',
      'movieVersionId',
    );
  if (
    !room.experiences.includes(version.experience) ||
    (version.dimension === '3D' && !room.supports3D)
  )
    throw new ShowtimeException(
      'SHOWTIME.FORMAT_MISMATCH',
      'Room does not support this movie format',
      'movieVersionId',
    );
  return {
    cinemaId: room.cinemaId,
    layoutId: room.layoutId,
    movieId: version.movieId,
    durationMinutes: version.durationMinutes,
    seatTypes: room.seatTypes,
    dimension: version.dimension,
    experience: version.experience,
  };
}

export function assertFuture(startAt: Date, now: Date) {
  if (!(startAt > now) || startAt.getTime() % (SLOT_MINUTES * MINUTE) !== 0)
    throw new ShowtimeException(
      'SHOWTIME.INVALID_TIME',
      'Start on a future five-minute mark',
      'startAt',
    );
}

export function checkSalesOpenAt(open: Date | null, start: Date) {
  if (open !== null && !(open < start))
    throw new ShowtimeException(
      'SHOWTIME.INVALID_TIME',
      'Sales must open before the screening starts',
      'salesOpenAt',
    );
  return open;
}

export function scheduleTimes(
  startAt: Date,
  durationMinutes: number,
  now: Date,
  prerollMinutes = DEFAULT_PREROLL_MINUTES,
) {
  assertFuture(startAt, now);
  if (
    !Number.isInteger(prerollMinutes) ||
    prerollMinutes < 0 ||
    prerollMinutes > MAX_PREROLL_MINUTES
  )
    throw new ShowtimeException(
      'SHOWTIME.INVALID_TIME',
      'Preroll must be 0 to 30 whole minutes',
      'prerollMinutes',
    );
  const endAt = new Date(startAt.getTime() + (durationMinutes + prerollMinutes) * MINUTE);
  return {
    startAt,
    prerollMinutes,
    endAt,
    blockedUntil: new Date(endAt.getTime() + CLEANING_MINUTES * MINUTE),
    salesCloseAt: new Date(
      Math.min(endAt.getTime(), startAt.getTime() + SALES_GRACE_MINUTES * MINUTE),
    ),
  };
}

export function defaultSalesOpenAt(showDate: string) {
  const open = new Date(
    Date.parse(showDate + 'T00:00:00+07:00') + BUSINESS_DAY_START_MINUTES * MINUTE,
  );
  open.setUTCDate(open.getUTCDate() - 3);
  return open;
}

type Window = Pick<Showtime, 'status' | 'salesOpenAt' | 'salesCloseAt'>;
export function isPublicShowtime(show: Pick<Window, 'status' | 'salesCloseAt'>, now: Date) {
  return show.status === 'published' && now < show.salesCloseAt;
}

export function isOnSale(show: Window, now: Date) {
  return isPublicShowtime(show, now) && show.salesOpenAt !== null && show.salesOpenAt <= now;
}
export function changeSalesOpenAt(show: Showtime, open: Date | null, now: Date) {
  if (show.status === 'cancelled')
    throw new ShowtimeException('SHOWTIME.INVALID_STATUS', 'Cannot change a cancelled screening');
  if (show.status === 'published' && show.salesOpenAt !== null && show.salesOpenAt <= now)
    throw new ShowtimeException('SHOWTIME.SALES_LOCKED', 'Sales have already opened');
  assertFuture(show.startAt, now);
  checkSalesOpenAt(open, show.startAt);
  return show.status === 'published' ? (open ?? defaultSalesOpenAt(show.showDate)) : open;
}

// Playback and sales overlap during the grace period.
export const SCREENING_PHASES = [
  'draft',
  'scheduled',
  'started',
  'completed',
  'cancelled',
] as const;
export function screeningPhase(
  show: Pick<Showtime, 'status' | 'startAt' | 'endAt'>,
  now: Date,
): (typeof SCREENING_PHASES)[number] {
  if (show.status !== 'published') return show.status;
  if (now >= show.endAt) return 'completed';
  return now >= show.startAt ? 'started' : 'scheduled';
}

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
