import type { RouteGroup } from '@/common/http';
import type { AuditWriter } from '@/modules/audit-logs';
import type { ConcessionCinemas } from '@/modules/concessions';
import type { OrderVenues } from '@/modules/orders';
import type { PriceListReferences } from '@/modules/pricing';
import type {
  CatalogSeatInventory,
  CatalogVenues,
  ScheduleRooms,
  ShowtimeLabels,
} from '@/modules/showtimes';
import type { AssignmentCinemas } from '@/modules/users';
import type { Db } from '@repo/backend/database';
import { AdminCinemasController } from './http/admin-cinemas.controller';
import { adminCinemasRoutes } from './http/admin-cinemas.routes';
import { AdminLayoutsController } from './http/admin-layouts.controller';
import { adminLayoutsRoutes } from './http/admin-layouts.routes';
import { AdminRoomsController } from './http/admin-rooms.controller';
import { adminRoomsRoutes } from './http/admin-rooms.routes';
import { AdminSeatTypesController } from './http/admin-seat-types.controller';
import { adminSeatTypesRoutes } from './http/admin-seat-types.routes';
import { AdminSeatsController } from './http/admin-seats.controller';
import { adminSeatsRoutes } from './http/admin-seats.routes';
import { CatalogCinemasController } from './http/catalog-cinemas.controller';
import { catalogCinemasRoutes } from './http/catalog-cinemas.routes';
import { CatalogCinemasRepository } from './model/catalog-cinemas.repository';
import { CatalogVenuesReader } from './model/catalog-venues.reader';
import { CinemasRepository } from './model/cinemas.repository';
import { LayoutRepository } from './model/layout.repository';
import { OrderVenuesReader } from './model/order-venues.reader';
import { PriceListReferencesReader } from './model/price-list-references.reader';
import { RoomsRepository } from './model/rooms.repository';
import { ScheduleRoomsReader } from './model/schedule-rooms.reader';
import { SeatTypesRepository } from './model/seat-types.repository';
import { SeatsRepository } from './model/seats.repository';
import { CatalogCinemasService } from './services/catalog-cinemas.service';
import type {
  CatalogConcessions,
  CinemaEmployees,
  CinemaShowtimeUsage,
  OrderSeatClaims,
  PublicScreeningReader,
  RoomShowtimeUsage,
  RoomVersionReader,
  SeatPricingCoverage,
  SeatShowtimeUsage,
} from './services/cinemas.ports';
import { CinemasService } from './services/cinemas.service';
import { LayoutService } from './services/layout.service';
import { RoomsService } from './services/rooms.service';
import { SeatTypesService } from './services/seat-types.service';
import { SeatsService } from './services/seats.service';

export type CinemasModuleDeps = {
  showtimeUsage: CinemaShowtimeUsage & RoomShowtimeUsage & SeatShowtimeUsage;
  employees: CinemaEmployees;
  versions: RoomVersionReader;
  audit: AuditWriter;
  screenings: PublicScreeningReader;
  claims: OrderSeatClaims;
  pricing: SeatPricingCoverage;
  concessions: CatalogConcessions;
};

export type CinemasModule = { routes: RouteGroup[]; seats: CatalogSeatInventory };

export type CinemasModuleFactory = {
  assignments: AssignmentCinemas;
  offerings: ConcessionCinemas;
  scheduleRooms: ScheduleRooms;
  layoutVersions: ShowtimeLabels['layoutVersions'];
  catalogVenues: CatalogVenues;
  orderVenues: OrderVenues;
  priceReferences: PriceListReferences;
  wire(deps: CinemasModuleDeps): CinemasModule;
};

export function createCinemasModule(db: Db): CinemasModuleFactory {
  const cinemas = new CinemasRepository(db);
  const offerings: ConcessionCinemas = {
    findById: (id) => cinemas.findById(id),
    lockById: (trx, id, mode) => cinemas.with(trx).lockById(id, mode),
  };
  const scheduleRooms = new ScheduleRoomsReader();
  const rooms = new RoomsRepository(db);
  const layouts = new LayoutRepository(db);
  const types = new SeatTypesRepository(db);

  return {
    assignments: cinemas,
    offerings,
    scheduleRooms,
    layoutVersions: scheduleRooms.layoutVersions.bind(scheduleRooms),
    catalogVenues: new CatalogVenuesReader(),
    orderVenues: new OrderVenuesReader(),
    priceReferences: new PriceListReferencesReader(),
    wire(deps: CinemasModuleDeps): CinemasModule {
      const { showtimeUsage, audit } = deps;
      const service = new CinemasService(db, cinemas, showtimeUsage, deps.employees, audit);
      const catalog = new CatalogCinemasService(new CatalogCinemasRepository(db));
      const roomService = new RoomsService(
        db,
        rooms,
        cinemas,
        layouts,
        showtimeUsage,
        deps.versions,
        audit,
      );
      const layoutService = new LayoutService(db, rooms, cinemas, types, audit, layouts);
      const seats = new SeatsService(
        db,
        new SeatsRepository(db),
        layouts,
        deps.screenings,
        showtimeUsage,
        deps.claims,
        deps.pricing,
        audit,
      );
      return {
        seats,
        routes: [
          ...adminCinemasRoutes(new AdminCinemasController(service, roomService)),
          ...catalogCinemasRoutes(new CatalogCinemasController(catalog, deps.concessions)),
          ...adminRoomsRoutes(new AdminRoomsController(roomService, layoutService)),
          adminLayoutsRoutes(new AdminLayoutsController(layoutService)),
          adminSeatsRoutes(new AdminSeatsController(seats)),
          adminSeatTypesRoutes(
            new AdminSeatTypesController(new SeatTypesService(db, types, audit)),
          ),
        ],
      };
    },
  };
}
