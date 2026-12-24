import type { AuthContext } from '@/common/auth';
import type { CancelPaidOrderResult, HistoryScope } from '@/modules/orders';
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

/** Proves that a caller paid for the order, before staff enter an account for them (#279). */
export interface OrderTransferNotes {
  /** What the bank receipts of this order show, one for each payment attempt. */
  transferNotes(orderId: string, requestId?: string): Promise<string[]>;
}
