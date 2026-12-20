import type { RouteGroup } from '@/common/http';
import type { AuditWriter } from '@/modules/audit-logs';
import type { SeatPricingCoverage } from '@/modules/cinemas';
import type { OrderPricing } from '@/modules/orders';
import type { SchedulePricing } from '@/modules/showtimes';
import type { Db } from '@repo/backend/database';
import { AdminPriceListsController } from './http/admin-price-lists.controller';
import { adminPriceListsRoutes } from './http/admin-price-lists.routes';
import { PriceListsRepository } from './model/price-lists.repository';
import type { OnSaleScreenings, PriceListReferences } from './services/price-lists.ports';
import { PriceListsService } from './services/price-lists.service';
import { SchedulePricingReader } from './services/schedule-pricing.reader';

export type PricingModuleDeps = {
  references: PriceListReferences;
  screenings: OnSaleScreenings;
  audit: AuditWriter;
};

export type PricingModule = { routes: RouteGroup[] };

export type PricingModuleFactory = {
  schedule: SchedulePricing;
  seatCoverage: SeatPricingCoverage;
  orderPricing: OrderPricing;
  wire(deps: PricingModuleDeps): PricingModule;
};

export function createPricingModule(db: Db): PricingModuleFactory {
  const lists = new PriceListsRepository(db);
  const reader = new SchedulePricingReader(lists);
  return {
    schedule: reader,
    seatCoverage: reader,
    orderPricing: { quote: reader.quoteForOrder.bind(reader) },
    wire(deps: PricingModuleDeps): PricingModule {
      const priceLists = new PriceListsService(
        db,
        lists,
        deps.references,
        deps.screenings,
        deps.audit,
      );
      return { routes: [adminPriceListsRoutes(new AdminPriceListsController(priceLists))] };
    },
  };
}
