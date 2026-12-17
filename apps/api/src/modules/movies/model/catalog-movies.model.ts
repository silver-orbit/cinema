import type { MovieGenre } from '@repo/contracts';
import type { MovieVersion } from './movie-versions.model';
import type { Movie } from './movies.model';

/** How the public catalog groups published movies. */
export const CATALOG_MOVIE_STATUSES = ['now_showing', 'coming_soon'] as const;
export type CatalogMovieStatus = (typeof CATALOG_MOVIE_STATUSES)[number];

export const CATALOG_MOVIE_SORT_FIELDS = ['releaseDate', 'title'] as const;
export type CatalogMovieSortField = (typeof CATALOG_MOVIE_SORT_FIELDS)[number];

/** Published movies always have a release date, so it is not nullable here. */
export type CatalogMovieCard = Pick<
  Movie,
  | 'id'
  | 'slug'
  | 'title'
  | 'synopsis'
  | 'posterUrl'
  | 'backdropUrl'
  | 'ageRating'
  | 'durationMinutes'
  | 'genres'
  | 'isFeatured'
> & { releaseDate: string };

export type CatalogMovieDetail = CatalogMovieCard &
  Pick<Movie, 'originalTitle' | 'trailerUrl' | 'directorNames' | 'castNames'>;

export type CatalogMovieFormat = Pick<
  MovieVersion,
  'id' | 'dimension' | 'experience' | 'audioLanguageCode' | 'subtitleLanguageCode'
>;

export type CatalogMovieSuggestion = Pick<Movie, 'id' | 'slug' | 'title' | 'posterUrl'>;

export type ListCatalogMoviesParams = {
  page: number;
  limit: number;
  q?: string;
  genre?: MovieGenre;
  status?: CatalogMovieStatus;
  isFeatured?: boolean;
  sort: `${CatalogMovieSortField}:${'asc' | 'desc'}`[];
};
