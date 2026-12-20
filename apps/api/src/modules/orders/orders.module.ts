import type { RouteGroup } from '@/common/http';
import type { OrderSeatClaims } from '@/modules/cinemas';
import type { ShowtimeBookings } from '@/modules/showtimes';
import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { OrdersController } from './http/orders.controller';
import { ordersRoutes } from './http/orders.routes';
import { OrderClaimsReader } from './model/order-claims.reader';
import { OrderSeatClaimsReader } from './model/order-seat-claims.reader';
import { OrdersRepository } from './model/orders.repository';
import { CheckoutService } from './services/checkout.service';
import { CreateOrderService } from './services/create-order.service';
import { EditOrderService } from './services/edit-order.service';
import {
  OrderExpirationService,
  type ExpirationScreenings,
} from './services/order-expiration.service';
import { OrderPaymentService } from './services/order-payment.service';
import { OrderSelectionService } from './services/order-selection.service';
import type { OrderCatalog, OrderPayments } from './services/orders.ports';

export type OrdersModuleDeps = {
  catalog: OrderCatalog;
  payments: OrderPayments;
  allowedOrigins: readonly string[];
  rateLimitStore?: RateLimitStore;
  screenings: ExpirationScreenings;
};

export type OrdersModule = { routes: RouteGroup[]; expiration: OrderExpirationService };

export type OrdersModuleFactory = {
  bookings: ShowtimeBookings;
  seatClaims: OrderSeatClaims;
  wire(deps: OrdersModuleDeps): OrdersModule;
};

export function createOrdersModule(db: Db): OrdersModuleFactory {
  const orders = new OrdersRepository(db);
  return {
    bookings: new OrderClaimsReader(),
    seatClaims: new OrderSeatClaimsReader(),
    wire({
      catalog,
      payments,
      allowedOrigins,
      rateLimitStore,
      screenings,
    }: OrdersModuleDeps): OrdersModule {
      const selection = new OrderSelectionService(catalog, orders);
      const create = new CreateOrderService(db, orders, selection);
      const payment = new OrderPaymentService(db, orders, selection, payments);
      const controller = new OrdersController(
        create,
        new CheckoutService(db, orders),
        new EditOrderService(db, orders, selection, catalog.screenings),
        payment,
      );
      return {
        expiration: new OrderExpirationService(db, orders, screenings),
        routes: [ordersRoutes(controller, allowedOrigins, rateLimitStore)],
      };
    },
  };
}
