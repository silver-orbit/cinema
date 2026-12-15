export const MOVIE_GENRES = [
  'Action',
  'Adventure',
  'Animation',
  'Comedy',
  'Crime',
  'Documentary',
  'Drama',
  'Family',
  'Fantasy',
  'History',
  'Horror',
  'Music',
  'Mystery',
  'Romance',
  'Sci-Fi',
  'TV Movie',
  'Thriller',
  'War',
  'Western',
] as const;
export type MovieGenre = (typeof MOVIE_GENRES)[number];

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
