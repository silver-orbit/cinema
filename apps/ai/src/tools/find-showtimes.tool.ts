import {
  DIMENSIONS,
  EXPERIENCES,
  MOVIE_GENRES,
  type ChatMovie,
  type ChatShowtime,
  type ChatToolResult,
} from '@repo/contracts';
import { tool } from 'ai';
import { z } from 'zod';
import {
  describeEmptyDay,
  findBookableShowtimes,
  findNearestDay,
  PARTIAL_DAY,
} from './bookable-showtimes';
import { describeCinemas, matchCinemas } from './find-cinemas.tool';
import { formatVietnamTime } from './format-time';
import { describeTitles, matchMovies, movieTitleInput } from './match-movies';
import { toResultList } from './result-list';
import { nearestOrShowDateInput, toShowDate } from './show-date';
import { isOver, toTimeRange } from './time-range';
import { toModel } from './to-model';
import type { ToolContext } from './tool-context';

const OVER =
  'Those hours are over and what was on then is not known: say that you cannot see it, not that nothing was on. To show what is left today, search again without a time.';
const localTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const inputSchema = z.object({
  date: nearestOrShowDateInput,
  ...movieTitleInput,
  genre: z.enum(MOVIE_GENRES).optional(),
  place: z
    .string()
    .optional()
    .describe(
      'City or cinema the last message names or refers back to, accents optional. Leave out for every cinema, such as for a total',
    ),
  timeFrom: localTime.optional().describe('Earliest start, HH:MM. Leave out for the whole day'),
  timeTo: localTime.optional().describe('Start before this, HH:MM'),
  dimension: z.enum(DIMENSIONS).optional(),
  experience: z
    .enum(EXPERIENCES)
    .optional()
    .describe('Type of screen, never of seat. Only when the customer names one, such as IMAX'),
});

export function findShowtimes({ catalog, deck, now }: ToolContext) {
  return tool({
    description:
      'Find screenings on one date that can still be booked. Those that have started or ended are not in the catalog, so nothing is known about them. Call it once per date.',
    inputSchema,
    execute: async ({ date, title, englishTitle, genre, place, timeFrom, timeTo, ...format }) => {
      const [movies, cinemas] = await Promise.all([
        title || englishTitle || genre ? catalog.movies({ genre }) : undefined,
        place ? catalog.cinemas() : undefined,
      ]);
      const matched = movies && matchMovies(movies, { title, englishTitle });
      const movieIds = matched && idsOf(matched);
      const cinemaIds = cinemas && idsOf(matchCinemas(cinemas, place!));
      if (movieIds?.length === 0) return nothing(describeTitles(movies!));
      if (cinemaIds?.length === 0) return nothing(describeCinemas(cinemas!));

      const context = { catalog, now };
      const filters = {
        movieId: onlyOne(movieIds),
        cinemaId: onlyOne(cinemaIds),
        ...toTimeRange({ timeFrom, timeTo }),
        ...format,
      };
      const matches = ({ movie, cinema }: ChatShowtime) =>
        (!movieIds || movieIds.includes(movie.id)) && (!cinemaIds || cinemaIds.includes(cinema.id));
      const showDate =
        date === 'nearest'
          ? ((await findNearestDay(context, { filters, matches })).day ?? toShowDate('today', now))
          : toShowDate(date, now);

      if (isOver(timeTo, showDate, now)) return nothing(OVER);
      const { showtimes, isPartial } = await findBookableShowtimes(context, {
        ...filters,
        showDate,
      });
      const matching = showtimes.filter(matches);
      if (matching.length === 0) {
        return nothing(
          isPartial
            ? PARTIAL_DAY
            : `${await describeEmptyDay(context, { filters, matches }, showDate)}${describeReleases(matched)}`,
        );
      }
      const { items, note } = toResultList(matching, {
        noun: `screenings that can still be booked on ${showDate}`,
        groupsOf: ({ cinema }) => [cinema.name],
      });
      return { ...deck.addShowtimes(items), note: isPartial ? PARTIAL_DAY : note };
    },
    toModelOutput: toModel((showtime: ChatShowtime & { ref: string }) =>
      summarizeShowtime(showtime, now),
    ),
  });
}

function idsOf(items: { id: string }[]): string[] {
  return items.map(({ id }) => id);
}

/** One match narrows the query; several are filtered after it. */
function onlyOne(ids: string[] | undefined): string | undefined {
  return ids?.length === 1 ? ids[0] : undefined;
}

/** Often the real answer to when a movie is on. */
function describeReleases(movies: ChatMovie[] = []): string {
  return movies
    .filter(({ status }) => status === 'coming_soon')
    .map(({ title, releaseDate }) => ` ${title} comes out on ${releaseDate}.`)
    .join('');
}

function nothing(note: string): ChatToolResult<ChatShowtime> {
  return { items: [], note };
}

function summarizeShowtime(
  { ref, startAt, endAt, movie, cinema, version, salesOpenAt }: ChatShowtime & { ref: string },
  now: Date,
) {
  const isOnSale = salesOpenAt !== null && new Date(salesOpenAt) <= now;
  return {
    ref,
    movie: movie.title,
    cinema: cinema.name,
    start: formatVietnamTime(startAt),
    end: formatVietnamTime(endAt),
    format: `${version.dimension} ${version.experience}`,
    ...(!isOnSale && {
      onSaleFrom: salesOpenAt ? formatVietnamTime(salesOpenAt) : 'not announced',
    }),
  };
}
