import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { CheckoutController } from './http/checkout.controller';
import { checkoutRoutes } from './http/checkout.routes';
import { OrdersRepository } from './model/orders.repository';
import { CheckoutService } from './services/checkout.service';
import type { OrderCatalog } from './services/order-ports';
import { OrderSelectionService } from './services/order-selection.service';
import { CreateOrderService } from './services/create-order.service';
import { CreateOrderController } from './http/create-order.controller';
import { createOrderRoutes } from './http/create-order.routes';

export function createOrdersModule(
  db: Db,
  catalog: OrderCatalog,
  allowedOrigins: readonly string[],
  rateLimitStore?: RateLimitStore,
) {
  const orders = new OrdersRepository(db);
  const create = new CreateOrderService(db, orders, new OrderSelectionService(catalog, orders));
  return {
    createRoutes: createOrderRoutes(
      new CreateOrderController(create),
      allowedOrigins,
      rateLimitStore,
    ),
    routes: checkoutRoutes(new CheckoutController(new CheckoutService(orders)), rateLimitStore),
  };
}
