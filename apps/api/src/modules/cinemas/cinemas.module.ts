import type { Db } from '@repo/backend/database';
import type { AuditLogsService } from '@/modules/audit-logs';
import { CatalogCinemasController } from './http/catalog-cinemas.controller';
import { catalogCinemasRoutes } from './http/catalog-cinemas.routes';
import { CinemasController } from './http/cinemas.controller';
import { cinemasRoutes } from './http/cinemas.routes';
import { CatalogCinemasRepository } from './model/catalog-cinemas.repository';
import type { CinemasRepository } from './model/cinemas.repository';
import { CatalogCinemasService } from './services/catalog-cinemas.service';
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
  const catalog = new CatalogCinemasService(new CatalogCinemasRepository(db));
  return {
    cinemas: service,
    catalog,
    routes: cinemasRoutes(new CinemasController(service)),
    catalogRoutes: catalogCinemasRoutes(new CatalogCinemasController(catalog)),
  };
}
