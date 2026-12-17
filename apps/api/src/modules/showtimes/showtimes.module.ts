import type { Db } from '@repo/backend/database';
import { CancelShowtimeController } from './http/cancel-showtime.controller';
import { cancelShowtimeRoutes } from './http/cancel-showtime.routes';
import { CatalogShowtimesController } from './http/catalog-showtimes.controller';
import { catalogShowtimesRoutes } from './http/catalog-showtimes.routes';
import { ShowtimesController } from './http/showtimes.controller';
import { catalogPriceRoutes, showtimesRoutes } from './http/showtimes.routes';
import { ShowtimesRepository } from './model/showtimes.repository';
import {
  CatalogShowtimesService,
  type CatalogDependencies,
} from './services/catalog-showtimes.service';
import type { ShowtimeBookings } from './services/booking-ports';
import { ShowtimeCancellationService } from './services/showtime-cancellation.service';
import { ShowtimesService, type ScheduleDependencies } from './services/showtimes.service';

export function createShowtimesModule(
  db: Db,
  deps: ScheduleDependencies,
  catalog: CatalogDependencies,
  /** Wired by booking (#148, #149); without it nothing holds seats yet. */
  bookings?: ShowtimeBookings,
) {
  const repository = new ShowtimesRepository(db);
  const showtimes = new ShowtimesService(db, repository, deps);
  const controller = new ShowtimesController(showtimes);
  return {
    showtimes,
    routes: showtimesRoutes(controller),
    cancelRoutes: cancelShowtimeRoutes(
      new CancelShowtimeController(
        new ShowtimeCancellationService(db, repository, deps.audit, bookings),
      ),
    ),
    catalogPriceRoutes: catalogPriceRoutes(controller),
    catalogRoutes: catalogShowtimesRoutes(
      new CatalogShowtimesController(new CatalogShowtimesService(db, catalog)),
    ),
  };
}
