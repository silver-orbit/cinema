import type { Db } from '@repo/backend/database';
import type { RouteGroup } from '@/common/http';
import { AuditLogsController } from './http/audit-logs.controller';
import { auditLogsRoutes } from './http/audit-logs.routes';
import { AuditLogsRepository } from './model/audit-logs.repository';
import type { AuditActors } from './services/audit-actors';
import { AuditLogsService } from './services/audit-logs.service';

export type AuditLogsModule = {
  routes: RouteGroup;
  /** Other modules call `record` in the transaction of their action. */
  auditLogs: AuditLogsService;
};

/** `actors` comes from the users module, which owns `users`. */
export function createAuditLogsModule(db: Db, actors: AuditActors): AuditLogsModule {
  const auditLogs = new AuditLogsService(new AuditLogsRepository(db), actors);
  return { routes: auditLogsRoutes(new AuditLogsController(auditLogs)), auditLogs };
}
