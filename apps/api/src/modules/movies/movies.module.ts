import type { RouteGroup } from '@/common/http';
import type { AuditWriter } from '@/modules/audit-logs';
import type { CatalogFilms, ScheduleVersions } from '@/modules/showtimes';
import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { AdminMovieImportsController } from './http/admin-movie-imports.controller';
import { adminMovieImportsRoutes } from './http/admin-movie-imports.routes';
import { AdminMovieVersionsController } from './http/admin-movie-versions.controller';
import { adminMovieVersionsRoutes } from './http/admin-movie-versions.routes';
import { AdminMoviesController } from './http/admin-movies.controller';
import { adminMoviesRoutes } from './http/admin-movies.routes';
import { CatalogMoviesController } from './http/catalog-movies.controller';
import { catalogMoviesRoutes } from './http/catalog-movies.routes';
import { CatalogFilmsReader } from './model/catalog-films.reader';
import { CatalogMoviesRepository } from './model/catalog-movies.repository';
import { MovieVersionsRepository } from './model/movie-versions.repository';
import { MoviesRepository } from './model/movies.repository';
import { ScheduleVersionsReader } from './model/schedule-versions.reader';
import type { TmdbClient } from './model/tmdb.client';
import { CatalogMoviesService } from './services/catalog-movies.service';
import { MovieImportsService } from './services/movie-imports.service';
import { MovieVersionsService } from './services/movie-versions.service';
import type { MovieShowtimeUsage } from './services/movies.ports';
import { MoviesService } from './services/movies.service';

export type MoviesModuleDeps = {
  showtimeUsage: MovieShowtimeUsage;
  audit: AuditWriter;
  tmdb: TmdbClient;
  rateLimitStore?: RateLimitStore;
};

export type MoviesModule = {
  routes: RouteGroup[];
  catalogMovies: CatalogMoviesService;
};

export type MoviesModuleFactory = {
  catalogFilms: CatalogFilms;
  versions: ScheduleVersions;
  wire(deps: MoviesModuleDeps): MoviesModule;
};

export function createMoviesModule(db: Db): MoviesModuleFactory {
  const repository = new MoviesRepository(db);
  const versionsRepository = new MovieVersionsRepository(db);
  return {
    catalogFilms: new CatalogFilmsReader(),
    versions: new ScheduleVersionsReader(),
    wire({ showtimeUsage, audit, tmdb, rateLimitStore }: MoviesModuleDeps): MoviesModule {
      const movies = new MoviesService(db, repository, versionsRepository, showtimeUsage, audit);
      const versions = new MovieVersionsService(
        db,
        repository,
        versionsRepository,
        showtimeUsage,
        audit,
      );
      const catalogMovies = new CatalogMoviesService(new CatalogMoviesRepository(db));
      return {
        catalogMovies,
        routes: [
          ...adminMoviesRoutes(new AdminMoviesController(movies, versions)),
          adminMovieImportsRoutes(
            new AdminMovieImportsController(new MovieImportsService(tmdb)),
            rateLimitStore,
          ),
          adminMovieVersionsRoutes(new AdminMovieVersionsController(versions)),
          catalogMoviesRoutes(new CatalogMoviesController(catalogMovies)),
        ],
      };
    },
  };
}
