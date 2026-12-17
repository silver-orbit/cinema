import type { Db } from '@repo/backend/database';
import { CatalogShowtimesController } from './http/catalog-showtimes.controller';
import { catalogShowtimesRoutes } from './http/catalog-showtimes.routes';
import { ShowtimesController } from './http/showtimes.controller';
import { catalogPriceRoutes, showtimesRoutes } from './http/showtimes.routes';
import { ShowtimesRepository } from './model/showtimes.repository';
import {
  CatalogShowtimesService,
  type CatalogDependencies,
} from './services/catalog-showtimes.service';
import { ShowtimesService, type ScheduleDependencies } from './services/showtimes.service';

export function createShowtimesModule(
  db: Db,
  deps: ScheduleDependencies,
  catalog: CatalogDependencies,
) {
  const showtimes = new ShowtimesService(db, new ShowtimesRepository(db), deps);
  const controller = new ShowtimesController(showtimes);
  return {
    showtimes,
    routes: showtimesRoutes(controller),
    catalogPriceRoutes: catalogPriceRoutes(controller),
    catalogRoutes: catalogShowtimesRoutes(
      new CatalogShowtimesController(new CatalogShowtimesService(db, catalog)),
    ),
  };
}
