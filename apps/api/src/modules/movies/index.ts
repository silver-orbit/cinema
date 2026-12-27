export { movieShareRoutes, type MovieShareRoutesOptions } from './http/movie-share.routes';
export type { MovieVersion } from './model/movie-versions.model';
export { TmdbClient } from './model/tmdb.client';
export {
  createMoviesModule,
  type MoviesModule,
  type MoviesModuleDeps,
  type MoviesModuleFactory,
} from './movies.module';
export type { MovieShowtimeUsage } from './services/movies.ports';
