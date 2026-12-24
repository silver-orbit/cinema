import type { Knex } from 'knex';
import type { NewLatePaymentRefund, Refund } from './refunds.model';

type RefundRow = Omit<Refund, 'account'> & {
  bankBin: string | null;
  accountNumber: string | null;
  accountName: string | null;
};
const columns = [
  'id',
  'order_id as orderId',
  'source',
  'status',
  'method',
  'amount',
  'percent',
  'bank_bin as bankBin',
  'account_number as accountNumber',
  'account_name as accountName',
  'account_issue as accountIssue',
  'created_at as createdAt',
  'completed_at as completedAt',
];

export class RefundsRepository {
  async createLatePayment(trx: Knex.Transaction, input: NewLatePaymentRefund): Promise<Refund> {
    const [row] = await trx('refunds')
      .insert({
        order_id: input.orderId,
        cinema_id: input.cinemaId,
        source: 'late_payment',
        payment_event_id: input.paymentEventId,
        status: 'awaiting_account',
        amount: input.amount,
        percent: 100,
      })
      .returning<RefundRow[]>(columns);
    return toRefund(row!);
  }
}

function toRefund({ bankBin, accountNumber, accountName, ...row }: RefundRow): Refund {
  const account =
    bankBin && accountNumber && accountName ? { bankBin, accountNumber, accountName } : null;
  return { ...row, account };
}
