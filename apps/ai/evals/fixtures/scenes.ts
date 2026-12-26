import type { ChatCinema, ChatMovie } from '@repo/contracts';
import { CINEMAS } from './cinemas';
import { BIG_MOVIES, MOVIES, WEEK_MOVIES } from './movies';
import {
  BIG_SHOWTIMES,
  LATE_SHOWTIMES,
  SHOWTIMES,
  STARTED_SHOWTIMES,
  WEEK_SHOWTIMES,
  type EvalShowtime,
} from './showtimes';

/** What the catalog holds and what time it is in Vietnam when the customer asks. */
export type Scene = {
  now: Date;
  movies: ChatMovie[];
  cinemas: ChatCinema[];
  showtimes: EvalShowtime[];
};

const friday = (time: string) => new Date(`2026-12-25T${time}:00+07:00`);
const cinemas = Object.values(CINEMAS);
const week = {
  movies: [...Object.values(MOVIES), ...Object.values(WEEK_MOVIES)],
  cinemas,
  showtimes: WEEK_SHOWTIMES,
};

export const SCENES = {
  small: {
    now: friday('15:00'),
    movies: Object.values(MOVIES),
    cinemas,
    showtimes: SHOWTIMES,
  },
  big: { now: friday('15:00'), movies: BIG_MOVIES, cinemas, showtimes: BIG_SHOWTIMES },
  started: { now: friday('13:06'), movies: BIG_MOVIES, cinemas, showtimes: STARTED_SHOWTIMES },
  late: { now: friday('22:40'), movies: BIG_MOVIES, cinemas, showtimes: LATE_SHOWTIMES },
  /** The provider still says Thursday, its own clock being UTC. */
  weekAtDawn: { ...week, now: friday('06:30') },
  weekAtNoon: { ...week, now: friday('13:06') },
  week: { ...week, now: friday('15:00') },
  /** Only the show after midnight is left. */
  weekAtNight: { ...week, now: friday('23:30') },
  weekAfterMidnight: { ...week, now: new Date('2026-12-26T00:30:00+07:00') },
} satisfies Record<string, Scene>;
export type SceneName = keyof typeof SCENES;

export function isBookable({ orderCreationDeadline }: EvalShowtime, now: Date): boolean {
  return new Date(orderCreationDeadline) > now;
}
