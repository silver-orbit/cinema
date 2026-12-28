import type { AuthContext } from '@/common/auth';
import type { CancelPaidOrderResult, HistoryScope } from '@/modules/orders';
import type { OrderStatus } from '@repo/contracts';
import type { Knex } from 'knex';
import type { RefundMail } from './refund-mail';

/** Queues mail in the transaction that changes the refund. Implemented by Delivery. */
export interface RefundMailQueue {
  enqueueRefund(trx: Knex.Transaction, mail: RefundMail): Promise<void>;
}

/** Order rules and writes behind a refund. Implemented by Orders. */
export interface RefundableOrders {
  /** Null when the paid order was already cancelled. Throws when it cannot be. */
  cancelPaid(
    trx: Knex.Transaction,
    scope: HistoryScope,
    orderId: string,
    version: number,
  ): Promise<CancelPaidOrderResult | null>;
  owns(trx: Knex.Transaction, scope: HistoryScope, orderId: string): Promise<boolean>;
}

/** Turns a customer session or a verified guest lookup into the orders they own. */
export interface BookingAccess {
  scope(auth: AuthContext | undefined, lookupToken: string | undefined): Promise<HistoryScope>;
}

/** What staff see of the order behind a refund. */
export type RefundedOrder = {
  orderId: string;
  bookingCode: string;
  status: OrderStatus;
  totalAmount: number;
  movieTitle: string;
  cinemaName: string;
  startAt: Date;
};
/** Implemented by Orders. */
export interface RefundedOrders {
  describe(trx: Knex.Transaction, orderIds: readonly string[]): Promise<Map<string, RefundedOrder>>;
  idByBookingCode(trx: Knex.Transaction, code: string): Promise<string | undefined>;
}

/** Full names of the staff who sent refunds. Implemented by Users. */
export interface RefundStaff {
  names(trx: Knex.Transaction, userIds: readonly string[]): Promise<Map<string, string>>;
}

/** Proves that a caller paid for the order, before staff enter an account for them (#279). */
export interface OrderTransferNotes {
  /** What the bank receipts of this order show, one for each payment attempt. */
  transferNotes(orderId: string, requestId?: string): Promise<string[]>;
}
