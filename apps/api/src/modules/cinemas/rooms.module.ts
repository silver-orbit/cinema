import type { Db } from '@repo/backend/database';
import type { AuditLogsService } from '@/modules/audit-logs';
import { RoomsController } from './http/rooms.controller';
import { roomsRoutes } from './http/rooms.routes';
import type { CinemasRepository } from './model/cinemas.repository';
import { LayoutRepository } from './model/layout.repository';
import { RoomsRepository } from './model/rooms.repository';
import { RoomsService, type RoomVersionReader } from './services/rooms.service';
import type { RoomShowtimeUsage } from './services/showtime-usage';

export function createRoomsModule(
  db: Db,
  cinemas: CinemasRepository,
  showtimeUsage: RoomShowtimeUsage,
  versions: RoomVersionReader,
  audit: Pick<AuditLogsService, 'record'>,
) {
  const service = new RoomsService(
    db,
    new RoomsRepository(db),
    cinemas,
    new LayoutRepository(db),
    showtimeUsage,
    versions,
    audit,
  );
  return { rooms: service, routes: roomsRoutes(new RoomsController(service)) };
}
