import type { RouteGroup } from '@/common/http';
import type { AuditWriter } from '@/modules/audit-logs';
import type { CatalogConcessions } from '@/modules/cinemas';
import type { OrderProducts } from '@/modules/orders';
import type { Db } from '@repo/backend/database';
import { AdminCinemaConcessionsController } from './http/admin-cinema-concessions.controller';
import { adminCinemaConcessionsRoutes } from './http/admin-cinema-concessions.routes';
import { AdminConcessionsController } from './http/admin-concessions.controller';
import { adminConcessionsRoutes } from './http/admin-concessions.routes';
import { ConcessionsRepository } from './model/concessions.repository';
import { OrderProductsReader } from './model/order-products.reader';
import {
  CinemaConcessionsService,
  type ConcessionCinemas,
} from './services/cinema-concessions.service';
import { ConcessionsService } from './services/concessions.service';

export type ConcessionsModuleDeps = { cinemas: ConcessionCinemas; audit: AuditWriter };

export type ConcessionsModule = { routes: RouteGroup[]; catalog: CatalogConcessions };

export type ConcessionsModuleFactory = {
  products: OrderProducts;
  wire(deps: ConcessionsModuleDeps): ConcessionsModule;
};

export function createConcessionsModule(db: Db): ConcessionsModuleFactory {
  const repository = new ConcessionsRepository(db);
  return {
    products: new OrderProductsReader(),
    wire({ cinemas, audit }: ConcessionsModuleDeps): ConcessionsModule {
      const concessions = new ConcessionsService(db, repository, audit);
      const cinemaConcessions = new CinemaConcessionsService(db, repository, cinemas, audit);
      return {
        catalog: cinemaConcessions,
        routes: [
          adminConcessionsRoutes(new AdminConcessionsController(concessions)),
          adminCinemaConcessionsRoutes(new AdminCinemaConcessionsController(cinemaConcessions)),
        ],
      };
    },
  };
}
