import type { Db } from '@repo/backend/database';
import type { AuditLogsService } from '@/modules/audit-logs';
import { LayoutController } from './http/layout.controller';
import { layoutRoutes } from './http/layout.routes';
import { RoomsRepository } from './model/rooms.repository';
import type { CinemasRepository } from './model/cinemas.repository';
import { LayoutService } from './services/layout.service';
import { SeatTypesRepository } from './model/seat-types.repository';

export function createLayoutModule(db: Db, cinemas: CinemasRepository, audit: AuditLogsService) {
  const service = new LayoutService(
    db,
    new RoomsRepository(db),
    cinemas,
    new SeatTypesRepository(db),
    audit,
  );
  return { service, routes: layoutRoutes(new LayoutController(service)) };
}
