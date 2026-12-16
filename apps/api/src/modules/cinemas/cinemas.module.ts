import type { Db } from '@repo/backend/database';
import type { AuditLogsService } from '@/modules/audit-logs';
import { CinemasController } from './http/cinemas.controller';
import { cinemasRoutes } from './http/cinemas.routes';
import type { CinemasRepository } from './model/cinemas.repository';
import type { CinemaEmployees } from './services/cinema-employees';
import { CinemasService } from './services/cinemas.service';
import type { CinemaShowtimeUsage } from './services/showtime-usage';

export function createCinemasModule(
  db: Db,
  cinemas: CinemasRepository,
  showtimeUsage: CinemaShowtimeUsage,
  employees: CinemaEmployees,
  audit: Pick<AuditLogsService, 'record'>,
) {
  const service = new CinemasService(db, cinemas, showtimeUsage, employees, audit);
  return { cinemas: service, routes: cinemasRoutes(new CinemasController(service)) };
}
