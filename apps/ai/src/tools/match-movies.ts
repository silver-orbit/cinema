import type { ChatMovie } from '@repo/contracts';
import { z } from 'zod';
import { containsWords, matchName } from './match-name';

const MIN_STORY_WORD = 4;

/** The catalog only has original titles, so the model translates while it fills the input. */
export const movieTitleInput = {
  title: z
    .string()
    .optional()
    .describe(
      'Movie title as the customer typed it, or part of it. Only to look up that movie itself: leave it out to compare movies or to find similar ones',
    ),
  englishTitle: z
    .string()
    .optional()
    .describe(
      'Always fill together with title: the English title of that movie, such as "Spider-Man" for "Người Nhện"',
    ),
};

type MovieTitle = { title?: string; englishTitle?: string };

/** Without a title every movie matches. */
export function matchMovies(movies: ChatMovie[], { title, englishTitle }: MovieTitle) {
  if (!title && !englishTitle) return movies;
  for (const name of [title, englishTitle]) {
    const found = name ? matchName(movies, name, (movie) => [movie.title]) : [];
    if (found.length > 0) return found;
  }
  return matchStories(movies, [title, englishTitle]);
}

/** A character such as Batman is often in the story and not in the title. */
function matchStories(movies: ChatMovie[], names: (string | undefined)[]) {
  const wanted = names.filter((name) => name !== undefined && name.length >= MIN_STORY_WORD);
  return movies.filter(({ synopsis }) =>
    wanted.some((name) => containsWords(synopsis ?? '', name!)),
  );
}

/** Lets the model try once more with a real title. */
export function describeTitles(movies: ChatMovie[]): string {
  if (movies.length === 0) return 'CVA has no such movie.';
  const titles = movies.map(({ title }) => title).join(', ');
  return `No title matches. CVA has: ${titles}. If the customer means one of these, maybe by a translated name, call again with its title. If not, say that CVA does not have it; these titles have no refs.`;
}
