import type { RouteGroup } from '@/common/http';
import type { Db } from '@repo/backend/database';
import { AdminAuditLogsController } from './http/admin-audit-logs.controller';
import { adminAuditLogsRoutes } from './http/admin-audit-logs.routes';
import { AuditLogsRepository } from './model/audit-logs.repository';
import {
  AuditLogsService,
  type AuditActors,
  type AuditWriter,
  type BatchAuditWriter,
  type OnceAuditWriter,
} from './services/audit-logs.service';

export type AuditLogsModuleDeps = { actors: AuditActors };

export type AuditLogsModule = {
  routes: RouteGroup[];
  writer: AuditWriter & BatchAuditWriter & OnceAuditWriter;
};

export type AuditLogsModuleFactory = {
  wire(deps: AuditLogsModuleDeps): AuditLogsModule;
};

export function createAuditLogsModule(db: Db): AuditLogsModuleFactory {
  const repository = new AuditLogsRepository(db);
  return {
    wire({ actors }: AuditLogsModuleDeps): AuditLogsModule {
      const writer = new AuditLogsService(repository, actors);
      return { writer, routes: [adminAuditLogsRoutes(new AdminAuditLogsController(writer))] };
    },
  };
}
