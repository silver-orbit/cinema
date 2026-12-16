import type { Db } from '@repo/backend/database';
import type { AuditLogsService } from '@/modules/audit-logs';
import { SeatTypesController } from './http/seat-types.controller';
import { seatTypesRoutes } from './http/seat-types.routes';
import { SeatTypesRepository } from './model/seat-types.repository';
import { SeatTypesService } from './services/seat-types.service';

export function createSeatTypesModule(db: Db, audit: Pick<AuditLogsService, 'record'>) {
  const seatTypes = new SeatTypesService(db, new SeatTypesRepository(db), audit);
  return { seatTypes, routes: seatTypesRoutes(new SeatTypesController(seatTypes)) };
}
