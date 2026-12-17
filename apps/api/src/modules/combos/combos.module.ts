import type { Db } from '@repo/backend/database';
import type { AuditLogsService } from '@/modules/audit-logs';
import { CombosController } from './http/combos.controller';
import { combosRoutes } from './http/combos.routes';
import { CombosRepository } from './model/combos.repository';
import { CombosService } from './services/combos.service';

export function createCombosModule(
  db: Db,
  audit: Pick<AuditLogsService, 'record'>,
  repository = new CombosRepository(db),
) {
  const combos = new CombosService(db, repository, audit);
  return { combos, repository, routes: combosRoutes(new CombosController(combos)) };
}
