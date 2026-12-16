import type { Dimension, Experience } from '@repo/contracts';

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

/** Fields an admin may write. `movieId` comes from the path and never changes. */
export const MOVIE_VERSION_EDITABLE_FIELDS = [
  'dimension',
  'experience',
  'audioLanguageCode',
  'subtitleLanguageCode',
  'status',
] as const satisfies readonly (keyof MovieVersion)[];
export type MovieVersionEditableField = (typeof MOVIE_VERSION_EDITABLE_FIELDS)[number];

/** What a screening shows. Changing one would rewrite screenings that already reference the version. */
export const MOVIE_VERSION_FORMAT_FIELDS = [
  'dimension',
  'experience',
  'audioLanguageCode',
  'subtitleLanguageCode',
] as const satisfies readonly MovieVersionEditableField[];

export type NewMovieVersion = Pick<MovieVersion, 'dimension' | 'experience' | 'audioLanguageCode'> &
  Partial<Pick<MovieVersion, 'subtitleLanguageCode' | 'status'>>;
export type MovieVersionChanges = Partial<Pick<MovieVersion, MovieVersionEditableField>>;

export type ListMovieVersionsParams = {
  page: number;
  limit: number;
  status?: MovieVersionStatus;
  dimension?: Dimension;
  experience?: Experience;
};
