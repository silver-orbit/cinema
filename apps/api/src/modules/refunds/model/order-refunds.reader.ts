import type { OrderRefunds } from '@/modules/orders';
import { maskAccountNumber, type RefundView } from '@repo/contracts';
import type { Knex } from 'knex';
import type { Refund } from '../model/refunds.model';
import type { RefundsRepository } from '../model/refunds.repository';

/** What the customer sees: never the full account number, operator or bank reference. */
export function toRefundView({ account, ...refund }: Refund): RefundView {
  return {
    refundId: refund.id,
    source: refund.source,
    status: refund.status,
    amount: refund.amount,
    percent: refund.percent,
    account: account && {
      bankBin: account.bankBin,
      accountNumberMasked: maskAccountNumber(account.accountNumber),
      accountName: account.accountName,
    },
    accountIssue: refund.accountIssue,
    createdAt: refund.createdAt.toISOString(),
    completedAt: refund.completedAt?.toISOString() ?? null,
  };
}

/** Implements the Orders port that shows refunds in the booking details. */
export class RefundViewsReader implements OrderRefunds {
  constructor(private readonly refunds: RefundsRepository) {}

  async forOrder(trx: Knex.Transaction, orderId: string) {
    return (await this.refunds.listByOrder(trx, orderId)).map(toRefundView);
  }
}
