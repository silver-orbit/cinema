import type { Db } from '@repo/backend/database';
import type { AuditLogsService } from '@/modules/audit-logs';
import { LayoutController } from './http/layout.controller';
import { layoutRoutes, roomLayoutRoutes } from './http/layout.routes';
import type { CinemasRepository } from './model/cinemas.repository';
import { LayoutRepository } from './model/layout.repository';
import { RoomsRepository } from './model/rooms.repository';
import { SeatTypesRepository } from './model/seat-types.repository';
import { LayoutService } from './services/layout.service';

export function createLayoutModule(db: Db, cinemas: CinemasRepository, audit: AuditLogsService) {
  const service = new LayoutService(
    db,
    new RoomsRepository(db),
    cinemas,
    new SeatTypesRepository(db),
    audit,
    new LayoutRepository(db),
  );
  const controller = new LayoutController(service);
  return {
    service,
    routes: layoutRoutes(controller),
    versionRoutes: roomLayoutRoutes(controller),
  };
}
