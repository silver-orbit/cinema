import { CARD_PREFIX } from '@/memory';
import { MOVIE_GENRES, type ChatMovie, type ChatToolResult } from '@repo/contracts';
import { tool } from 'ai';
import { z } from 'zod';
import { findBookableShowtimes, PARTIAL_DAY } from './bookable-showtimes';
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
  date: showDateInput.optional(),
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
      ...filters
    }): Promise<ChatToolResult<ChatMovie>> => {
      const [movies, day] = await Promise.all([
        catalog.movies(filters),
        date
          ? findBookableShowtimes({ catalog, now }, { showDate: toShowDate(date, now) })
          : undefined,
      ]);
      const named = matchMovies(movies, { title, englishTitle });
      if (named.length === 0) return { items: [], note: describeTitles(movies) };
      const showingIds = day && new Set(day.showtimes.map(({ movie }) => movie.id));
      const found = showingIds ? named.filter(({ id }) => showingIds.has(id)) : named;
      if (found.length === 0) {
        return {
          items: [],
          note: day?.isPartial ? PARTIAL_DAY : 'No screening that can still be booked that day.',
        };
      }
      const { items, note } = toResultList(nowShowingFirst(found), {
        noun: 'movies',
        groupsOf: ({ status }) => [STATUS_LABELS[status] ?? status],
      });
      return {
        ...deck.add(CARD_PREFIX.movie, items, ({ id }) => id),
        note: day?.isPartial ? PARTIAL_DAY : note,
      };
    },
    toModelOutput: toModel(summarizeMovie),
  });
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
  status,
}: ChatMovie & { ref: string }) {
  return {
    ref,
    title,
    genres,
    ageRating,
    minutes: durationMinutes,
    status,
    synopsis: synopsis?.slice(0, SYNOPSIS_LENGTH),
  };
}
