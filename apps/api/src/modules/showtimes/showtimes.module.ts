import type { Db } from '@repo/backend/database';
import { ShowtimesController } from './http/showtimes.controller';
import { showtimesRoutes } from './http/showtimes.routes';
import { ShowtimesRepository } from './model/showtimes.repository';
import { ShowtimesService, type ScheduleDependencies } from './services/showtimes.service';

export function createShowtimesModule(db: Db, deps: ScheduleDependencies) {
  const showtimes = new ShowtimesService(db, new ShowtimesRepository(db), deps);
  return { showtimes, routes: showtimesRoutes(new ShowtimesController(showtimes)) };
}
