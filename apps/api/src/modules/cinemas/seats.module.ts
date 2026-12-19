import type { Db } from '@repo/backend/database';
import type { AuditLogsService } from '@/modules/audit-logs';
import { SeatsController } from './http/seats.controller';
import { catalogSeatRoutes, seatRoutes } from './http/seats.routes';
import { LayoutRepository } from './model/layout.repository';
import { SeatsRepository } from './model/seats.repository';
import type {
  OrderSeatClaims,
  PublicScreeningReader,
  SeatPricingCoverage,
  SeatShowtimeUsage,
} from './services/seat-ports';
import { SeatsService } from './services/seats.service';

export function createSeatsModule(
  db: Db,
  screenings: PublicScreeningReader,
  showtimes: SeatShowtimeUsage,
  claims: OrderSeatClaims,
  pricing: SeatPricingCoverage,
  audit: Pick<AuditLogsService, 'record'>,
) {
  const service = new SeatsService(
    db,
    new SeatsRepository(db),
    new LayoutRepository(db),
    screenings,
    showtimes,
    claims,
    pricing,
    audit,
  );
  const controller = new SeatsController(service);
  return {
    service,
    catalogRoutes: catalogSeatRoutes(controller),
    routes: seatRoutes(controller),
  };
}
