import type { RouteGroup } from '@/common/http';
import type { LatePaymentRefunds, OrderRefunds } from '@/modules/orders';
import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { RefundsController } from './http/refunds.controller';
import { refundsRoutes } from './http/refunds.routes';
import { OrderRefundsReader } from './model/order-refunds.reader';
import { RefundsRepository } from './model/refunds.repository';
import { LatePaymentRefundsService } from './services/late-payment-refunds.service';
import { RefundRequestsService } from './services/refund-requests.service';
import type { BookingAccess, RefundableOrders, RefundMailQueue } from './services/refunds.ports';

export type RefundsModuleDeps = {
  orders: RefundableOrders;
  access: BookingAccess;
  allowedOrigins: readonly string[];
  rateLimitStore?: RateLimitStore;
};
export type RefundsModule = { routes: RouteGroup[] };

export type RefundsModuleFactory = {
  /** Implement the Orders ports; available before Orders itself is wired. */
  /** Implement the Orders ports; available before Orders itself is wired. */
  latePayments: LatePaymentRefunds;
  orderRefunds: OrderRefunds;
  wire(deps: RefundsModuleDeps): RefundsModule;
};

export function createRefundsModule(db: Db, mail: RefundMailQueue): RefundsModuleFactory {
  const refunds = new RefundsRepository();
  return {
    latePayments: new LatePaymentRefundsService(refunds, mail),
    orderRefunds: new OrderRefundsReader(refunds),
    wire({ orders, access, allowedOrigins, rateLimitStore }: RefundsModuleDeps): RefundsModule {
      const requests = new RefundRequestsService(db, refunds, orders, mail);
      const controller = new RefundsController(requests, access);
      return { routes: [refundsRoutes(controller, allowedOrigins, rateLimitStore)] };
    },
  };
}
