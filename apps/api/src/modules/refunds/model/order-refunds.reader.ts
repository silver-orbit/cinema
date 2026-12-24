import type { OrderRefunds } from '@/modules/orders';
import type { Knex } from 'knex';
import { refundForOwner } from './refunds.model';
import type { RefundsRepository } from './refunds.repository';

/** Implements the Orders port that shows refunds in the booking details. */
export class OrderRefundsReader implements OrderRefunds {
  constructor(private readonly refunds: RefundsRepository) {}

  async forOrder(trx: Knex.Transaction, orderId: string) {
    return (await this.refunds.listByOrder(trx, orderId)).map(refundForOwner);
  }
}
