import type { MovieGenre } from '@repo/contracts';

export const MOVIE_STATUSES = ['draft', 'published', 'archived'] as const;
export type MovieStatus = (typeof MOVIE_STATUSES)[number];

export type Movie = {
  id: string;
  tmdbId: number | null;
  title: string;
  slug: string;
  originalTitle: string | null;
  synopsis: string | null;
  durationMinutes: number | null;
  /** YYYY-MM-DD. */
  releaseDate: string | null;
  ageRating: string | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  trailerUrl: string | null;
  genres: MovieGenre[];
  directorNames: string[];
  castNames: string[];
  isFeatured: boolean;
  status: MovieStatus;
  createdAt: Date;
  updatedAt: Date;
};

export const MOVIE_SORT_FIELDS = ['createdAt', 'title', 'releaseDate'] as const;
export type MovieSortField = (typeof MOVIE_SORT_FIELDS)[number];

/** Fields an admin may write. Status, id and timestamps are not here. */
export const MOVIE_EDITABLE_FIELDS = [
  'tmdbId',
  'title',
  'slug',
  'originalTitle',
  'synopsis',
  'durationMinutes',
  'releaseDate',
  'ageRating',
  'posterUrl',
  'backdropUrl',
  'trailerUrl',
  'genres',
  'directorNames',
  'castNames',
  'isFeatured',
] as const satisfies readonly (keyof Movie)[];
export type MovieEditableField = (typeof MOVIE_EDITABLE_FIELDS)[number];

export type MovieFields = Pick<Movie, MovieEditableField>;
export type NewMovie = Pick<Movie, 'title' | 'slug'> & Partial<MovieFields>;
export type MovieChanges = Partial<MovieFields>;

/** Must be set before a movie is published, and stay set while it is. */
export const PUBLISH_REQUIRED_FIELDS = [
  'durationMinutes',
  'releaseDate',
  'ageRating',
  'posterUrl',
] as const satisfies readonly MovieEditableField[];

export type ListMoviesParams = {
  page: number;
  limit: number;
  q?: string;
  status?: MovieStatus;
  genre?: MovieGenre;
  sort: `${MovieSortField}:${'asc' | 'desc'}`[];
};
