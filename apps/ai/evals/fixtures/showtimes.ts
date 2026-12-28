import type { ChatCinema, ChatMovie, ChatShowtime } from '@repo/contracts';
import { CINEMAS } from './cinemas';
import { BIG_MOVIES, MOVIES, WEEK_MOVIES } from './movies';

export const TODAY = '2026-12-25';
export const TOMORROW = '2026-12-26';
export const SUNDAY = '2026-12-27';

/** `showDate` runs from 05:00 to 05:00, as in the real catalog. */
export type EvalShowtime = ChatShowtime & { showDate: string };
type Format = { dimension?: string; experience?: string };

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
let count = 0;

function show(
  cinema: ChatCinema,
  movie: ChatMovie,
  showDate: string,
  time: string,
  { dimension = '2D', experience = 'STANDARD' }: Format = {},
): EvalShowtime {
  count += 1;
  const isAfterMidnight = time < '05:00';
  const start = Date.parse(`${showDate}T${time}:00+07:00`) + (isAfterMidnight ? DAY_MS : 0);
  return {
    id: `00000000-0000-4000-8000-${String(count).padStart(12, '0')}`,
    showDate,
    startAt: new Date(start).toISOString(),
    endAt: new Date(start + movie.durationMinutes! * MINUTE_MS).toISOString(),
    salesOpenAt: '2026-12-20T00:00:00.000Z',
    orderCreationDeadline: new Date(start + 5 * MINUTE_MS).toISOString(),
    cinema,
    movie,
    version: { dimension, experience },
  };
}

const { saigon, hanoi, danang } = CINEMAS;
const IMAX = { experience: 'IMAX' };

export const SHOWTIMES: EvalShowtime[] = [
  show(saigon, MOVIES.toyStory, TODAY, '16:10'),
  show(saigon, MOVIES.inception, TODAY, '19:20', IMAX),
  show(saigon, MOVIES.mai, TODAY, '20:40'),
  show(saigon, MOVIES.conjuring, TODAY, '22:30'),
  show(hanoi, MOVIES.coco, TODAY, '16:45'),
  show(hanoi, MOVIES.interstellar, TODAY, '20:15', IMAX),
  show(hanoi, MOVIES.mai, TODAY, '21:35'),
  show(danang, MOVIES.toyStory, TODAY, '18:25'),
  show(saigon, MOVIES.coco, TOMORROW, '10:05'),
  show(saigon, MOVIES.interstellar, TOMORROW, '19:50'),
  show(hanoi, MOVIES.inception, TOMORROW, '20:30'),
  show(danang, MOVIES.coco, SUNDAY, '09:15'),
  show(danang, MOVIES.coco, SUNDAY, '14:55'),
  show(saigon, MOVIES.coco, SUNDAY, '11:40'),
];

/** 28 screenings tonight. The short film starts 13th but ends first. */
export const BIG_SHOWTIMES: EvalShowtime[] = Array.from({ length: 28 }, (_, index) => {
  const minutes = 18 * 60 + index * 5;
  const time = [Math.floor(minutes / 60), minutes % 60]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
  const cinema = [saigon, saigon, hanoi, danang][index % 4]!;
  const movie = index === 12 ? BIG_MOVIES[14]! : BIG_MOVIES[(index * 3) % 14]!;
  return show(cinema, movie, TODAY, time);
});

/** Nine screenings at each hour: at 13:06 the first nine can no longer be booked. */
export const STARTED_SHOWTIMES: EvalShowtime[] = ['13:00', '17:00', '21:00'].flatMap((time, slot) =>
  Array.from({ length: 9 }, (_, index) =>
    show([saigon, hanoi, danang][index % 3]!, BIG_MOVIES[(slot * 5 + index) % 16]!, TODAY, time),
  ),
);

/** At 22:40 one screening is left. */
export const LATE_SHOWTIMES: EvalShowtime[] = [
  show(hanoi, BIG_MOVIES[0]!, TODAY, '19:00'),
  show(saigon, BIG_MOVIES[1]!, TODAY, '22:30'),
  show(saigon, BIG_MOVIES[11]!, TODAY, '23:15'),
  show(saigon, BIG_MOVIES[2]!, TOMORROW, '10:00'),
];

type WeeklyShow = [ChatCinema, ChatMovie, time: string, days: number[], format?: Format];

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
/** Not on today, which is where an assistant tends to say that a movie is not on at all. */
const FROM_TOMORROW = [1, 2, 3, 4, 5, 6];

const WEEKLY: WeeklyShow[] = [
  [saigon, MOVIES.coco, '09:00', EVERY_DAY],
  [saigon, WEEK_MOVIES.insideOut, '13:00', FROM_TOMORROW],
  [saigon, MOVIES.coco, '14:00', FROM_TOMORROW],
  [saigon, WEEK_MOVIES.darkKnight, '16:30', EVERY_DAY],
  [saigon, WEEK_MOVIES.spiderMan, '19:00', EVERY_DAY, IMAX],
  [saigon, MOVIES.mai, '20:00', [0, 1, 2]],
  [saigon, WEEK_MOVIES.endgame, '21:30', EVERY_DAY],
  [hanoi, WEEK_MOVIES.insideOut, '09:30', FROM_TOMORROW],
  [hanoi, MOVIES.toyStory, '10:00', EVERY_DAY],
  [hanoi, MOVIES.coco, '17:00', EVERY_DAY],
  [hanoi, WEEK_MOVIES.dunePartTwo, '19:30', EVERY_DAY, IMAX],
  [hanoi, MOVIES.interstellar, '21:00', EVERY_DAY],
  [danang, WEEK_MOVIES.turningRed, '11:00', EVERY_DAY],
  [danang, WEEK_MOVIES.dune, '15:30', EVERY_DAY],
  [danang, WEEK_MOVIES.infinityWar, '18:30', EVERY_DAY, { dimension: '3D' }],
  [danang, MOVIES.inception, '22:30', EVERY_DAY],
  [danang, MOVIES.conjuring, '00:45', [0, 1]],
];

const FIRST_DAY_MS = Date.parse(`${TODAY}T00:00:00Z`);

/** Seven days from Friday 25/12, more than one page of the catalog. */
export const WEEK_SHOWTIMES: EvalShowtime[] = EVERY_DAY.flatMap((day) => {
  const showDate = new Date(FIRST_DAY_MS + day * DAY_MS).toISOString().slice(0, 10);
  return WEEKLY.filter(([, , , days]) => days.includes(day)).map(
    ([cinema, movie, time, , format]) => show(cinema, movie, showDate, time, format),
  );
});

/** Saturday and Sunday cost more. */
export function pricesOf({ showDate }: EvalShowtime) {
  const isWeekend = [0, 6].includes(new Date(showDate).getUTCDay());
  return [
    { seatTypeCode: 'STANDARD', amount: isWeekend ? 95_000 : 85_000 },
    { seatTypeCode: 'COUPLE', amount: isWeekend ? 195_000 : 175_000 },
  ];
}
