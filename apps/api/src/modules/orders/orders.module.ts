import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { CheckoutController } from './http/checkout.controller';
import { checkoutRoutes } from './http/checkout.routes';
import { OrdersRepository } from './model/orders.repository';
import { CheckoutService } from './services/checkout.service';

export function createOrdersModule(db: Db, rateLimitStore?: RateLimitStore) {
  const orders = new OrdersRepository(db);
  return {
    routes: checkoutRoutes(new CheckoutController(new CheckoutService(orders)), rateLimitStore),
  };
}
