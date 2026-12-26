import type { RouteGroup } from '@/common/http';
import type { OnceAuditWriter } from '@/modules/audit-logs';
import type { Db } from '@repo/backend/database';
import { AdminReconciliationsController } from './http/admin-reconciliations.controller';
import { adminReconciliationsRoutes } from './http/admin-reconciliations.routes';
import { AdminReconciliationsService } from './services/admin-reconciliations.service';
import type {
  ReconciledOrders,
  ReconciliationClient,
  ReconciliationStaff,
} from './services/reconciliations.ports';

export type ReconciliationsModuleDeps = {
  client: ReconciliationClient;
  orders: ReconciledOrders;
  staff: ReconciliationStaff;
  audit: OnceAuditWriter;
};

export type ReconciliationsModule = {
  routes: RouteGroup[];
};

export type ReconciliationsModuleFactory = {
  wire(deps: ReconciliationsModuleDeps): ReconciliationsModule;
};

export function createReconciliationsModule(db: Db): ReconciliationsModuleFactory {
  return {
    wire({ client, orders, staff, audit }: ReconciliationsModuleDeps): ReconciliationsModule {
      const service = new AdminReconciliationsService(db, client, orders, staff, audit);
      return {
        routes: [adminReconciliationsRoutes(new AdminReconciliationsController(service))],
      };
    },
  };
}
