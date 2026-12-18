import type { Db } from '@repo/backend/database';
import type { AuditLogsService } from '@/modules/audit-logs';
import { PriceListsController } from './http/price-lists.controller';
import { priceListsRoutes } from './http/price-lists.routes';
import { PriceListsRepository } from './model/price-lists.repository';
import type { OnSaleScreenings, PriceListReferences } from './services/price-list-ports';
import { PriceListsService } from './services/price-lists.service';

export function createPricingModule(
  db: Db,
  deps: {
    references: PriceListReferences;
    screenings: OnSaleScreenings;
    audit: Pick<AuditLogsService, 'record'>;
  },
) {
  const priceLists = new PriceListsService(
    db,
    new PriceListsRepository(db),
    deps.references,
    deps.screenings,
    deps.audit,
  );
  return { priceLists, routes: priceListsRoutes(new PriceListsController(priceLists)) };
}
