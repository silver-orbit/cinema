export type AgeRating = 'P' | 'K' | 'T13' | 'T16' | 'T18';

export type MovieStatus = 'now-showing' | 'coming-soon';

export const MOVIE_STATUS_LABELS: Record<MovieStatus, string> = {
  'now-showing': 'Now Showing',
  'coming-soon': 'Coming Soon',
};

export type MovieSummary = {
  id: string;
  title: string;
  synopsis: string;
  genres: string[];
  ageRating: AgeRating;
  status: MovieStatus;
  durationMinutes: number;
  releaseYear: number;
  posterUrl: string;
  backdropUrl: string;
};
