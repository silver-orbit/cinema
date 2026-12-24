import type { Knex } from 'knex';
import type { RefundMail } from './refund-mail';

/** Queues mail in the transaction that changes the refund. Implemented by Delivery. */
export interface RefundMailQueue {
  enqueueRefund(trx: Knex.Transaction, mail: RefundMail): Promise<void>;
}

/** Proves that a caller paid for the order, before staff enter an account for them (#279). */
export interface OrderTransferNotes {
  /** What the bank receipts of this order show, one for each payment attempt. */
  transferNotes(orderId: string, requestId?: string): Promise<string[]>;
}
