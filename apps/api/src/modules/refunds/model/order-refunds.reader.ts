import type { OrderRefunds } from '@/modules/orders';
import type { Knex } from 'knex';
import { refundForManager, refundForOwner } from './refunds.model';
import type { RefundsRepository } from './refunds.repository';

/** Implements the Orders port that shows refunds in the booking and admin order details. */
export class OrderRefundsReader implements OrderRefunds {
  constructor(private readonly refunds: RefundsRepository) {}

  async forOrder(trx: Knex.Transaction, orderId: string) {
    return (await this.refunds.listByOrder(trx, orderId)).map(refundForOwner);
  }

  async processedForOrder(trx: Knex.Transaction, orderId: string) {
    return (await this.refunds.listByOrder(trx, orderId)).map(refundForManager);
  }
}
