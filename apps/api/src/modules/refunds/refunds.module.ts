import type { RouteGroup } from '@/common/http';
import type { AuditWriter } from '@/modules/audit-logs';
import type { LatePaymentRefunds, OrderRefunds } from '@/modules/orders';
import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { AdminRefundsController } from './http/admin-refunds.controller';
import { adminRefundsRoutes } from './http/admin-refunds.routes';
import { RefundsController } from './http/refunds.controller';
import { refundsRoutes } from './http/refunds.routes';
import { OrderRefundsReader } from './model/order-refunds.reader';
import { RefundMailStateReader } from './model/refund-mail-state.reader';
import { RefundsRepository } from './model/refunds.repository';
import { LatePaymentRefundsService } from './services/late-payment-refunds.service';
import { RefundRequestsService } from './services/refund-requests.service';
import type {
  BookingAccess,
  OrderTransferNotes,
  RefundableOrders,
  RefundedOrders,
  RefundMailQueue,
  RefundStaff,
} from './services/refunds.ports';
import { StaffRefundsService } from './services/staff-refunds.service';

export type RefundsModuleDeps = {
  orders: RefundableOrders;
  access: BookingAccess;
  refundedOrders: RefundedOrders;
  staff: RefundStaff;
  transferNotes: OrderTransferNotes;
  audit: AuditWriter;
  allowedOrigins: readonly string[];
  rateLimitStore?: RateLimitStore;
};
export type RefundsModule = { routes: RouteGroup[] };

export type RefundsModuleFactory = {
  /** Implement the Orders and Delivery ports; available before Orders itself is wired. */
  latePayments: LatePaymentRefunds;
  orderRefunds: OrderRefunds;
  mailState: RefundMailStateReader;
  wire(deps: RefundsModuleDeps): RefundsModule;
};

export function createRefundsModule(db: Db, mail: RefundMailQueue): RefundsModuleFactory {
  const refunds = new RefundsRepository();
  return {
    latePayments: new LatePaymentRefundsService(refunds, mail),
    orderRefunds: new OrderRefundsReader(refunds),
    mailState: new RefundMailStateReader(refunds),
    wire({
      orders,
      access,
      refundedOrders,
      staff,
      transferNotes,
      audit,
      allowedOrigins,
      rateLimitStore,
    }: RefundsModuleDeps): RefundsModule {
      const requests = new RefundRequestsService(db, refunds, orders, mail);
      const controller = new RefundsController(requests, access);
      const staffRefunds = new StaffRefundsService(
        db,
        refunds,
        refundedOrders,
        staff,
        transferNotes,
        mail,
        audit,
      );
      return {
        routes: [
          refundsRoutes(controller, allowedOrigins, rateLimitStore),
          adminRefundsRoutes(new AdminRefundsController(staffRefunds), rateLimitStore),
        ],
      };
    },
  };
}
