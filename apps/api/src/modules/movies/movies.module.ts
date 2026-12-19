import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { AuditLogsService } from '@/modules/audit-logs';
import { CatalogMoviesController } from './http/catalog-movies.controller';
import { catalogMoviesRoutes } from './http/catalog-movies.routes';
import { MovieImportsController } from './http/movie-imports.controller';
import { movieImportsRoutes } from './http/movie-imports.routes';
import { MovieVersionsController } from './http/movie-versions.controller';
import { movieVersionsRoutes } from './http/movie-versions.routes';
import { MoviesController } from './http/movies.controller';
import { moviesRoutes } from './http/movies.routes';
import { CatalogMoviesRepository } from './model/catalog-movies.repository';
import { MovieVersionsRepository } from './model/movie-versions.repository';
import { MoviesRepository } from './model/movies.repository';
import type { TmdbClient } from './model/tmdb.client';
import { CatalogMoviesService } from './services/catalog-movies.service';
import { MovieImportsService } from './services/movie-imports.service';
import { MovieVersionsService } from './services/movie-versions.service';
import { MoviesService } from './services/movies.service';
import type { MovieShowtimeUsage } from './services/showtime-usage';

export function createMoviesModule(
  db: Db,
  showtimeUsage: MovieShowtimeUsage,
  audit: Pick<AuditLogsService, 'record'>,
  imports: { tmdb: TmdbClient; rateLimitStore?: RateLimitStore },
) {
  const repository = new MoviesRepository(db);
  const versionsRepository = new MovieVersionsRepository(db);
  const movies = new MoviesService(db, repository, versionsRepository, showtimeUsage, audit);
  const versions = new MovieVersionsService(
    db,
    repository,
    versionsRepository,
    showtimeUsage,
    audit,
  );
  return {
    movies,
    versions,
    routes: [
      moviesRoutes(new MoviesController(movies)),
      ...movieVersionsRoutes(new MovieVersionsController(versions)),
      movieImportsRoutes(
        new MovieImportsController(new MovieImportsService(imports.tmdb)),
        imports.rateLimitStore,
      ),
      catalogMoviesRoutes(
        new CatalogMoviesController(new CatalogMoviesService(new CatalogMoviesRepository(db))),
      ),
    ],
  };
}
