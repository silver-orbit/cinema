import {
  DIMENSIONS,
  EXPERIENCES,
  MOVIE_GENRES,
  type ChatShowtime,
  type ChatToolResult,
} from '@repo/contracts';
import { MAX_ROWS } from '@/clients/catalog.client';
import { tool } from 'ai';
import { z } from 'zod';
import { describeCinemas, matchCinemas } from './find-cinemas.tool';
import { formatVietnamTime } from './format-time';
import { matchName } from './match-name';
import { toTimeRange } from './time-range';
import { toModel } from './to-model';
import type { ToolContext } from './tool-context';

const MAX_SHOWTIMES = 20;
const localTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const inputSchema = z.object({
  date: z.iso.date().describe('YYYY-MM-DD. A show after midnight belongs to the evening before.'),
  movie: z.string().optional().describe('Part of the title, accents optional'),
  genre: z.enum(MOVIE_GENRES).optional(),
  place: z.string().optional().describe('City or cinema name, accents optional'),
  timeFrom: localTime.optional().describe('Earliest start, HH:MM. Leave out for the whole day'),
  timeTo: localTime.optional().describe('Start before this, HH:MM'),
  dimension: z.enum(DIMENSIONS).optional(),
  experience: z.enum(EXPERIENCES).optional().describe('Screen type'),
});

export function findShowtimes({ catalog, deck }: ToolContext) {
  return tool({
    description: 'Find screenings on one date. Call it once per date.',
    inputSchema,
    execute: async ({ date, movie, genre, place, timeFrom, timeTo, ...format }) => {
      const [movies, cinemas] = await Promise.all([
        movie || genre ? catalog.movies({ genre }) : undefined,
        place ? catalog.cinemas() : undefined,
      ]);
      const movieIds = movies && idsOf(movie ? matchName(movies, movie, titleOf) : movies);
      const cinemaIds = cinemas && idsOf(matchCinemas(cinemas, place!));
      if (movieIds?.length === 0) return nothing('CVA has no such movie.');
      if (cinemaIds?.length === 0) return nothing(describeCinemas(cinemas!));

      const found = await catalog.showtimes({
        showDate: date,
        movieId: onlyOne(movieIds),
        cinemaId: onlyOne(cinemaIds),
        ...toTimeRange({ timeFrom, timeTo }),
        ...format,
      });
      const matching = found.filter(
        (showtime) =>
          (!movieIds || movieIds.includes(showtime.movie.id)) &&
          (!cinemaIds || cinemaIds.includes(showtime.cinema.id)),
      );
      return {
        items: deck.addShowtimes(matching.slice(0, MAX_SHOWTIMES)),
        note: noteFor(matching.length, found.length >= MAX_ROWS),
      };
    },
    toModelOutput: toModel(summarizeShowtime),
  });
}

function idsOf(items: { id: string }[]): string[] {
  return items.map(({ id }) => id);
}

function titleOf({ title }: { title: string }): string[] {
  return [title];
}

/** One match narrows the query; several are filtered after it. */
function onlyOne(ids: string[] | undefined): string | undefined {
  return ids?.length === 1 ? ids[0] : undefined;
}

function nothing(note: string): ChatToolResult<ChatShowtime> {
  return { items: [], note };
}

function noteFor(count: number, isPartial: boolean): string | undefined {
  if (isPartial) {
    return `Only part of a long day was searched and ${Math.min(count, MAX_SHOWTIMES)} screenings are listed. Ask for a cinema, a movie or a time.`;
  }
  if (count === 0) return 'No screening matches.';
  if (count > MAX_SHOWTIMES) return `${count} screenings match, only ${MAX_SHOWTIMES} are listed.`;
  return undefined;
}

function summarizeShowtime({
  ref,
  startAt,
  endAt,
  movie,
  cinema,
  version,
  isOnSale,
}: ChatShowtime & { ref: string }) {
  return {
    ref,
    movie: movie.title,
    cinema: cinema.name,
    start: formatVietnamTime(startAt),
    end: formatVietnamTime(endAt),
    format: `${version.dimension} ${version.experience}`,
    ...(!isOnSale && { soldOnline: false }),
  };
}
