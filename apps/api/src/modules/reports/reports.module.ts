import type { RouteGroup } from '@/common/http';
import type { Db } from '@repo/backend/database';
import { AdminReportsController } from './http/admin-reports.controller';
import { adminReportsRoutes } from './http/admin-reports.routes';
import { ReportsRepository } from './model/reports.repository';
import { ReportsService } from './services/reports.service';

export type ReportsModule = { routes: RouteGroup[] };

export function createReportsModule(db: Db): ReportsModule {
  const repository = new ReportsRepository(db);
  const service = new ReportsService(db, repository);
  const controller = new AdminReportsController(service);
  return { routes: [adminReportsRoutes(controller)] };
}
