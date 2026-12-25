import { CARD_PREFIX } from '@/memory';
import { MOVIE_GENRES, type ChatMovie, type ChatToolResult } from '@repo/contracts';
import { tool } from 'ai';
import { z } from 'zod';
import { matchName } from './match-name';
import { toModel } from './to-model';
import type { ToolContext } from './tool-context';

const MOVIE_STATUSES = ['now_showing', 'coming_soon'] as const;
const MAX_MOVIES = 12;
const SYNOPSIS_LENGTH = 160;

const inputSchema = z.object({
  title: z.string().optional().describe('Part of the title, accents optional'),
  genre: z.enum(MOVIE_GENRES).optional(),
  status: z.enum(MOVIE_STATUSES).optional(),
});

export function findMovies({ catalog, deck }: ToolContext) {
  return tool({
    description: 'Find movies with their genres and synopsis. Leave every field out to list all.',
    inputSchema,
    execute: async ({ title, ...filters }): Promise<ChatToolResult<ChatMovie>> => {
      const movies = await catalog.movies(filters);
      const found = title ? matchName(movies, title, (movie) => [movie.title]) : movies;
      return {
        items: deck.add(CARD_PREFIX.movie, found.slice(0, MAX_MOVIES), ({ id }) => id),
        note: noteFor(found.length),
      };
    },
    toModelOutput: toModel(summarizeMovie),
  });
}

function noteFor(count: number): string | undefined {
  if (count === 0) return 'CVA has no such movie.';
  return count > MAX_MOVIES ? `${count} movies match, only ${MAX_MOVIES} are listed.` : undefined;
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
