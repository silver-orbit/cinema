import type { Db } from '@repo/backend/database';
import type { AuditLogsService } from '@/modules/audit-logs';
import { MoviesController } from './http/movies.controller';
import { moviesRoutes } from './http/movies.routes';
import { MoviesRepository } from './model/movies.repository';
import { MoviesService } from './services/movies.service';
import type { MovieShowtimeUsage } from './services/showtime-usage';

export function createMoviesModule(
  db: Db,
  showtimeUsage: MovieShowtimeUsage,
  audit: Pick<AuditLogsService, 'record'>,
) {
  const movies = new MoviesService(db, new MoviesRepository(db), showtimeUsage, audit);
  return { movies, routes: moviesRoutes(new MoviesController(movies)) };
}
