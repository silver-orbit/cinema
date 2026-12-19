import { EditOrderController } from './http/edit-order.controller';
import { editOrderRoutes } from './http/edit-order.routes';
import { EditOrderService } from './services/edit-order.service';
import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { CheckoutController } from './http/checkout.controller';
import { checkoutRoutes } from './http/checkout.routes';
import { CreateOrderController } from './http/create-order.controller';
import { createOrderRoutes } from './http/create-order.routes';
import { OrderPaymentController } from './http/order-payment.controller';
import { orderPaymentRoutes } from './http/order-payment.routes';
import { OrdersRepository } from './model/orders.repository';
import { CheckoutService } from './services/checkout.service';
import { CreateOrderService } from './services/create-order.service';
import { OrderPaymentService } from './services/order-payment.service';
import type { OrderCatalog, OrderPayments } from './services/order-ports';
import { OrderSelectionService } from './services/order-selection.service';

export function createOrdersModule(
  db: Db,
  catalog: OrderCatalog,
  payments: OrderPayments,
  allowedOrigins: readonly string[],
  rateLimitStore?: RateLimitStore,
) {
  const orders = new OrdersRepository(db);
  const selection = new OrderSelectionService(catalog, orders);
  const create = new CreateOrderService(db, orders, selection);
  const payment = new OrderPaymentService(db, orders, selection, payments);
  return {
    editRoutes: editOrderRoutes(
      new EditOrderController(new EditOrderService(db, orders, selection, catalog.screenings)),
      allowedOrigins,
      rateLimitStore,
    ),
    createRoutes: createOrderRoutes(
      new CreateOrderController(create),
      allowedOrigins,
      rateLimitStore,
    ),
    paymentRoutes: orderPaymentRoutes(
      new OrderPaymentController(payment),
      allowedOrigins,
      rateLimitStore,
    ),
    routes: checkoutRoutes(new CheckoutController(new CheckoutService(orders)), rateLimitStore),
  };
}
