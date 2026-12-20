import type { RouteGroup } from '@/common/http';
import type {
  CinemaShowtimeUsage,
  PublicScreeningReader as PublicScreenings,
  RoomShowtimeUsage,
  SeatShowtimeUsage,
} from '@/modules/cinemas';
import type { MovieShowtimeUsage } from '@/modules/movies';
import type { ExpirationScreenings, OrderScreenings } from '@/modules/orders';
import type { OnSaleScreenings } from '@/modules/pricing';
import type { Db } from '@repo/backend/database';
import { AdminShowtimesController } from './http/admin-showtimes.controller';
import { adminShowtimesRoutes } from './http/admin-showtimes.routes';
import { CatalogShowtimesController } from './http/catalog-showtimes.controller';
import { catalogShowtimesRoutes } from './http/catalog-showtimes.routes';
import { CatalogShowtimesRepository } from './model/catalog-showtimes.repository';
import { ExpirationScreeningsReader } from './model/expiration-screenings.reader';
import { ShowtimeUsageReader } from './model/showtime-usage.reader';
import { ShowtimesRepository } from './model/showtimes.repository';
import {
  CatalogShowtimesService,
  type CatalogDependencies,
} from './services/catalog-showtimes.service';
import type { CatalogSeatInventory } from './services/catalog.ports';
import { OnSaleScreeningsReader } from './services/on-sale-screenings.reader';
import { PublicScreeningReader } from './services/public-screening.reader';
import type { ShowtimeBookings } from './services/schedule.ports';
import { ShowtimeCancellationService } from './services/showtime-cancellation.service';
import { ShowtimePricingService } from './services/showtime-pricing.service';
import { ShowtimesService, type ScheduleDependencies } from './services/showtimes.service';

export type ShowtimesModuleDeps = {
  schedule: ScheduleDependencies;
  catalog: CatalogDependencies;
  bookings: ShowtimeBookings;
  seats: CatalogSeatInventory;
};

export type ShowtimesModule = { routes: RouteGroup[] };

export type ShowtimesModuleFactory = {
  screenings: OrderScreenings;
  usage: CinemaShowtimeUsage & RoomShowtimeUsage & SeatShowtimeUsage & MovieShowtimeUsage;
  expiration: ExpirationScreenings;
  publicScreenings(deps: CatalogDependencies): PublicScreenings;
  onSaleScreenings(deps: Pick<ScheduleDependencies, 'rooms' | 'versions'>): OnSaleScreenings;
  wire(deps: ShowtimesModuleDeps): ShowtimesModule;
};

export function createShowtimesModule(db: Db): ShowtimesModuleFactory {
  const repository = new ShowtimesRepository(db);
  const catalogRepository = new CatalogShowtimesRepository(db);
  const screenings: OrderScreenings = {
    findById: (trx, id) => repository.with(trx).findById(id),
    lockById: (trx, id) => repository.with(trx).lockById(id),
  };
  return {
    screenings,
    usage: new ShowtimeUsageReader(),
    expiration: new ExpirationScreeningsReader(),
    publicScreenings({ venues, films }: CatalogDependencies) {
      return new PublicScreeningReader(catalogRepository, venues, films);
    },
    onSaleScreenings({ rooms, versions }: Pick<ScheduleDependencies, 'rooms' | 'versions'>) {
      return new OnSaleScreeningsReader(rooms, versions);
    },
    wire({ schedule, catalog, bookings, seats }: ShowtimesModuleDeps): ShowtimesModule {
      const showtimes = new ShowtimesService(db, repository, schedule);
      const pricing = new ShowtimePricingService(db, repository, schedule);
      const controller = new AdminShowtimesController(
        showtimes,
        new ShowtimeCancellationService(db, repository, schedule.audit, bookings),
        pricing,
      );
      const catalogController = new CatalogShowtimesController(
        new CatalogShowtimesService(catalogRepository, db, catalog),
        pricing,
        seats,
      );
      return {
        routes: [adminShowtimesRoutes(controller), catalogShowtimesRoutes(catalogController)],
      };
    },
  };
}
