import { AdminOrdersController } from './http/admin-orders.controller';
import { adminOrdersRoutes } from './http/admin-orders.routes';
import { AdminOrdersService } from './services/admin-orders.service';
import { AdminCounterController } from './http/admin-counter.controller';
import { adminCounterRoutes } from './http/admin-counter.routes';
import { CounterService } from './services/counter.service';
import { MeOrdersController } from './http/me-orders.controller';
import { meOrdersRoutes } from './http/me-orders.routes';
import { BookingAccessService } from './services/booking-access.service';
import { OrderCancellationService } from './services/order-cancellation.service';
import { BookingHistoryService } from './services/booking-history.service';
import { BookingLookupController } from './http/booking-lookup.controller';
import { bookingLookupRoutes } from './http/booking-lookup.routes';
import { BookingLookupService } from './services/booking-lookup.service';
import { PaymentEventsService } from './services/payment-events.service';
import { TicketResendService } from './services/ticket-resend.service';
import { TicketResendController } from './http/ticket-resend.controller';
import { ticketResendRoutes } from './http/ticket-resend.routes';
import { paymentEventsRoutes } from './http/payment-events.routes';
import { OrderTicketsService } from './services/order-tickets.service';
import type {
  BookingLookupMailer,
  BookingLookupOtp,
  LatePaymentRefunds,
  OrderRefunds,
  OrderStaff,
  OrderTickets,
  OrderTicketDelivery,
} from './services/orders.ports';
import type { BookingLookupSessions } from './model/booking-lookup.model';
import type { RouteGroup } from '@/common/http';
import type { OrderSeatClaims } from '@/modules/cinemas';
import type { ShowtimeBookings } from '@/modules/showtimes';
import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { OrdersController } from './http/orders.controller';
import { ordersRoutes } from './http/orders.routes';
import { OrderClaimsReader } from './model/order-claims.reader';
import { OrderMailReader } from './model/order-mail.reader';
import { OrderSeatClaimsReader } from './model/order-seat-claims.reader';
import { ReconciledOrdersReader } from './model/reconciled-orders.reader';
import { RefundedOrdersReader } from './model/refunded-orders.reader';
import { TicketHoldersReader } from './model/ticket-holders.reader';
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
import type { OrderCatalog, OrderPaymentHistory, OrderPayments } from './services/orders.ports';

export type OrdersModuleDeps = {
  catalog: OrderCatalog;
  payments: OrderPayments;
  paymentHistory: OrderPaymentHistory;
  tickets: OrderTickets;
  delivery: OrderTicketDelivery;
  refunds: LatePaymentRefunds;
  orderRefunds: OrderRefunds;
  staff: OrderStaff;
  allowedOrigins: readonly string[];
  rateLimitStore?: RateLimitStore;
  screenings: ExpirationScreenings;
  lookup: { otp: BookingLookupOtp; mailer: BookingLookupMailer; sessions: BookingLookupSessions };
};

export type OrdersModule = {
  routes: RouteGroup[];
  expiration: OrderExpirationService;
  ticketReader: OrderTicketsService;
  cancellations: OrderCancellationService;
  access: BookingAccessService;
};

export type OrdersModuleFactory = {
  bookings: ShowtimeBookings;
  seatClaims: OrderSeatClaims;
  ticketHolders: TicketHoldersReader;
  refundedOrders: RefundedOrdersReader;
  reconciledOrders: ReconciledOrdersReader;
  refundMailOrders: OrderMailReader;
  wire(deps: OrdersModuleDeps): OrdersModule;
};

export function createOrdersModule(db: Db): OrdersModuleFactory {
  const orders = new OrdersRepository(db);
  return {
    bookings: new OrderClaimsReader(),
    seatClaims: new OrderSeatClaimsReader(),
    ticketHolders: new TicketHoldersReader(),
    refundedOrders: new RefundedOrdersReader(),
    reconciledOrders: new ReconciledOrdersReader(),
    refundMailOrders: new OrderMailReader(),
    wire({
      catalog,
      payments,
      paymentHistory,
      tickets,
      delivery,
      refunds,
      orderRefunds,
      staff,
      allowedOrigins,
      rateLimitStore,
      screenings,
      lookup,
    }: OrdersModuleDeps): OrdersModule {
      const selection = new OrderSelectionService(catalog, orders);
      const create = new CreateOrderService(db, orders, selection);
      const payment = new OrderPaymentService(db, orders, selection, payments);
      const ticketReader = new OrderTicketsService(orders, tickets);
      const events = new PaymentEventsService(
        db,
        orders,
        catalog.screenings,
        tickets,
        delivery,
        refunds,
      );
      const controller = new OrdersController(
        create,
        new CheckoutService(db, orders, ticketReader),
        new EditOrderService(db, orders, selection, catalog.screenings, payments),
        payment,
      );
      const history = new BookingHistoryService(db, orders, ticketReader, orderRefunds);
      const lookupService = new BookingLookupService(
        db,
        orders,
        lookup.otp,
        lookup.mailer,
        lookup.sessions,
      );
      const counter = new CounterService(
        db,
        orders,
        catalog.screenings,
        tickets,
        ticketReader,
        staff,
      );
      const adminOrders = new AdminOrdersService(
        db,
        orders,
        tickets,
        orderRefunds,
        staff,
        paymentHistory,
      );
      const resends = new TicketResendService(db, orders, ticketReader, delivery);
      const access = new BookingAccessService(lookupService);
      return {
        expiration: new OrderExpirationService(db, orders, screenings),
        ticketReader,
        cancellations: new OrderCancellationService(orders, catalog.screenings, tickets),
        access,
        routes: [
          ordersRoutes(controller, allowedOrigins, rateLimitStore),
          paymentEventsRoutes(events),
          meOrdersRoutes(new MeOrdersController(history), rateLimitStore),
          bookingLookupRoutes(
            new BookingLookupController(lookupService, history, lookup.sessions.ttlSeconds),
            allowedOrigins,
            rateLimitStore,
          ),
          adminCounterRoutes(new AdminCounterController(counter), rateLimitStore),
          adminOrdersRoutes(new AdminOrdersController(adminOrders)),
          ticketResendRoutes(
            new TicketResendController(resends, access),
            allowedOrigins,
            rateLimitStore,
          ),
        ],
      };
    },
  };
}
