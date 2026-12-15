import type { Dimension, Experience } from '@/common/screening-format';

export const MOVIE_VERSION_STATUSES = ['active', 'inactive'] as const;
export type MovieVersionStatus = (typeof MOVIE_VERSION_STATUSES)[number];

export type MovieVersion = {
  id: string;
  movieId: string;
  dimension: Dimension;
  experience: Experience;
  audioLanguageCode: string;
  subtitleLanguageCode: string | null;
  status: MovieVersionStatus;
  createdAt: Date;
  updatedAt: Date;
};
