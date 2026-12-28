import { CARD_PREFIX } from '@/memory';
import {
  MOVIE_GENRES,
  type ChatMovie,
  type ChatShowtime,
  type ChatToolResult,
} from '@repo/contracts';
import { tool } from 'ai';
import { z } from 'zod';
import { describeEmptyDay, findBookableShowtimes, PARTIAL_DAY } from './bookable-showtimes';
import { describeTitles, matchMovies, movieTitleInput } from './match-movies';
import { toResultList } from './result-list';
import { showDateInput, toShowDate } from './show-date';
import { toModel } from './to-model';
import type { ToolContext } from './tool-context';

const MOVIE_STATUSES = ['now_showing', 'coming_soon'] as const;
const STATUS_LABELS: Record<string, string> = {
  now_showing: 'now showing',
  coming_soon: 'coming soon',
};
const SYNOPSIS_LENGTH = 160;

const inputSchema = z.object({
  ...movieTitleInput,
  genre: z.enum(MOVIE_GENRES).optional(),
  status: z.enum(MOVIE_STATUSES).optional(),
  maxMinutes: z.number().optional().describe('Longest length, such as 120 for under two hours'),
  date: showDateInput
    .optional()
    .describe(
      `Only when the customer names one day, never for a month or "soon". ${showDateInput.description}`,
    ),
});

export function findMovies({ catalog, deck, now }: ToolContext) {
  return tool({
    description:
      'Find movies with their genres and synopsis. Leave every field out to list all. With a date, only movies that can still be booked on that day.',
    inputSchema,
    execute: async ({
      title,
      englishTitle,
      date,
      maxMinutes = Infinity,
      ...filters
    }): Promise<ChatToolResult<ChatMovie>> => {
      const context = { catalog, now };
      const showDate = date && toShowDate(date, now);
      const [movies, day] = await Promise.all([
        catalog.movies(filters),
        showDate ? findBookableShowtimes(context, { showDate }) : undefined,
      ]);
      const named = matchMovies(movies, { title, englishTitle });
      if (named.length === 0) return { items: [], note: describeTitles(movies) };
      const showingIds = day && new Set(day.showtimes.map(({ movie }) => movie.id));
      const showing = showingIds ? named.filter(({ id }) => showingIds.has(id)) : named;
      const found = showing.filter(({ durationMinutes }) => (durationMinutes ?? 0) <= maxMinutes);
      if (found.length === 0 && showing.length > 0) {
        return { items: [], note: `None of the ${showing.length} movies is that short.` };
      }
      if (found.length === 0 && showDate) {
        const ids = new Set(named.map(({ id }) => id));
        const matches = ({ movie }: ChatShowtime) => ids.has(movie.id);
        return {
          items: [],
          note: day?.isPartial
            ? PARTIAL_DAY
            : await describeEmptyDay(context, { matches }, showDate),
        };
      }
      const { items, note } = toResultList(nowShowingFirst(found), {
        noun: 'movies',
        groupsOf: ({ status }) => [STATUS_LABELS[status] ?? status],
      });
      return {
        ...deck.add(CARD_PREFIX.movie, items, ({ id }) => id),
        note: day?.isPartial ? PARTIAL_DAY : `${note} ${describeGenres(found)}`,
      };
    },
    toModelOutput: toModel(summarizeMovie),
  });
}

function describeGenres(movies: ChatMovie[]): string {
  const genres = new Set(movies.flatMap((movie) => movie.genres));
  return `Genres: ${[...genres].toSorted().join(', ')}.`;
}

/** A long list is folded, and most customers want to go now. */
function nowShowingFirst(movies: ChatMovie[]): ChatMovie[] {
  return movies.toSorted(
    (a, b) => Number(b.status === 'now_showing') - Number(a.status === 'now_showing'),
  );
}

function summarizeMovie({
  ref,
  title,
  genres,
  synopsis,
  ageRating,
  durationMinutes,
  releaseDate,
  status,
}: ChatMovie & { ref: string }) {
  return {
    ref,
    title,
    genres,
    ageRating,
    minutes: durationMinutes,
    status,
    releaseDate,
    synopsis: synopsis?.slice(0, SYNOPSIS_LENGTH),
  };
}
