import type { RefundMailStateReader as DeliveryRefundMailState } from '@/modules/delivery';
import type { Knex } from 'knex';
import type { RefundsRepository } from './refunds.repository';

/** Implements the Delivery port checking whether a refund still waits for a bank account. */
export class RefundMailStateReader implements DeliveryRefundMailState {
  constructor(private readonly refunds: RefundsRepository) {}

  async isAwaitingAccount(trx: Knex.Transaction, refundId: string): Promise<boolean> {
    return (await this.refunds.findStatus(trx, refundId)) === 'awaiting_account';
  }
}
