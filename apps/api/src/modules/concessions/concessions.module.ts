import type { Db } from '@repo/backend/database';
import type { AuditLogsService } from '@/modules/audit-logs';
import { CatalogCinemaConcessionsController } from './http/catalog-cinema-concessions.controller';
import { catalogCinemaConcessionsRoutes } from './http/catalog-cinema-concessions.routes';
import { CinemaConcessionsController } from './http/cinema-concessions.controller';
import { cinemaConcessionsRoutes } from './http/cinema-concessions.routes';
import { ConcessionsController } from './http/concessions.controller';
import { concessionsRoutes } from './http/concessions.routes';
import { ConcessionsRepository } from './model/concessions.repository';
import type { ConcessionCinemas } from './services/cinema-reader';
import { CinemaConcessionsService } from './services/cinema-concessions.service';
import { ConcessionsService } from './services/concessions.service';

export function createConcessionsModule(
  db: Db,
  cinemas: ConcessionCinemas,
  audit: Pick<AuditLogsService, 'record'>,
  repository = new ConcessionsRepository(db),
) {
  const concessions = new ConcessionsService(db, repository, audit);
  const cinemaConcessions = new CinemaConcessionsService(db, repository, cinemas, audit);
  return {
    concessions,
    cinemaConcessions,
    repository,
    routes: concessionsRoutes(new ConcessionsController(concessions)),
    cinemaRoutes: cinemaConcessionsRoutes(new CinemaConcessionsController(cinemaConcessions)),
    catalogRoutes: catalogCinemaConcessionsRoutes(
      new CatalogCinemaConcessionsController(cinemaConcessions),
    ),
  };
}
