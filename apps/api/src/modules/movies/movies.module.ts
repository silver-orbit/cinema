import type { Db } from '@repo/backend/database';
import type { AuditLogsService } from '@/modules/audit-logs';
import { MovieVersionsController } from './http/movie-versions.controller';
import { movieVersionsRoutes } from './http/movie-versions.routes';
import { MoviesController } from './http/movies.controller';
import { moviesRoutes } from './http/movies.routes';
import { MovieVersionsRepository } from './model/movie-versions.repository';
import { MoviesRepository } from './model/movies.repository';
import { MovieVersionsService } from './services/movie-versions.service';
import { MoviesService } from './services/movies.service';
import type { MovieShowtimeUsage } from './services/showtime-usage';

export function createMoviesModule(
  db: Db,
  showtimeUsage: MovieShowtimeUsage,
  audit: Pick<AuditLogsService, 'record'>,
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
    ],
  };
}
