import type { RouteGroup } from '@/common/http';
import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { RefundsController } from './http/refunds.controller';
import { refundsRoutes } from './http/refunds.routes';
import { RefundsRepository } from './model/refunds.repository';
import { LatePaymentRefundsService } from './services/late-payment-refunds.service';
import { RefundRequestsService } from './services/refund-requests.service';
import { RefundViewsReader } from './services/refund-views.reader';
import type { BookingAccess, RefundableOrders, RefundMailQueue } from './services/refunds.ports';

export type RefundsModuleDeps = {
  orders: RefundableOrders;
  access: BookingAccess;
  allowedOrigins: readonly string[];
  rateLimitStore?: RateLimitStore;
};
export type RefundsModule = { routes: RouteGroup[] };

export function createRefundsModule(db: Db, mail: RefundMailQueue) {
  const refunds = new RefundsRepository();
  return {
    /** Implement the Orders ports; available before Orders itself is wired. */
    latePayments: new LatePaymentRefundsService(refunds, mail),
    views: new RefundViewsReader(refunds),
    wire({ orders, access, allowedOrigins, rateLimitStore }: RefundsModuleDeps): RefundsModule {
      const requests = new RefundRequestsService(db, refunds, orders, mail);
      const controller = new RefundsController(requests, access);
      return { routes: [refundsRoutes(controller, allowedOrigins, rateLimitStore)] };
    },
  };
}
