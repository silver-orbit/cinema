import type { Db } from '@repo/backend/database';
import type { AuditLogsService } from '@/modules/audit-logs';
import { CatalogCinemaCombosController } from './http/catalog-cinema-combos.controller';
import { catalogCinemaCombosRoutes } from './http/catalog-cinema-combos.routes';
import { CinemaCombosController } from './http/cinema-combos.controller';
import { cinemaCombosRoutes } from './http/cinema-combos.routes';
import { CombosController } from './http/combos.controller';
import { combosRoutes } from './http/combos.routes';
import { CombosRepository } from './model/combos.repository';
import type { ComboCinemas } from './services/cinema-reader';
import { CinemaCombosService } from './services/cinema-combos.service';
import { CombosService } from './services/combos.service';

export function createCombosModule(
  db: Db,
  cinemas: ComboCinemas,
  audit: Pick<AuditLogsService, 'record'>,
  repository = new CombosRepository(db),
) {
  const combos = new CombosService(db, repository, audit);
  const cinemaCombos = new CinemaCombosService(db, repository, cinemas, audit);
  return {
    combos,
    cinemaCombos,
    repository,
    routes: combosRoutes(new CombosController(combos)),
    cinemaRoutes: cinemaCombosRoutes(new CinemaCombosController(cinemaCombos)),
    catalogRoutes: catalogCinemaCombosRoutes(new CatalogCinemaCombosController(cinemaCombos)),
  };
}
