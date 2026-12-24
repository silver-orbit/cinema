import type { BankAccount } from '@repo/contracts';
import type { Knex } from 'knex';
import type { NewCancellationRefund, NewLatePaymentRefund, Refund } from './refunds.model';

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
  'processed_by as processedBy',
];

export class RefundsRepository {
  async createCancellation(trx: Knex.Transaction, input: NewCancellationRefund): Promise<Refund> {
    const [row] = await trx('refunds')
      .insert({
        order_id: input.orderId,
        cinema_id: input.cinemaId,
        source: 'cancellation',
        status: 'requested',
        amount: input.amount,
        percent: input.percent,
        ...accountColumns(input.account),
      })
      .returning<RefundRow[]>(columns);
    return toRefund(row!);
  }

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

  async listByOrder(trx: Knex.Transaction, orderId: string): Promise<Refund[]> {
    const rows = await trx('refunds')
      .where({ order_id: orderId })
      .orderBy([
        { column: 'created_at', order: 'desc' },
        { column: 'id', order: 'desc' },
      ])
      .select<RefundRow[]>(columns);
    return rows.map(toRefund);
  }

  async findCancellation(trx: Knex.Transaction, orderId: string): Promise<Refund | undefined> {
    const row = await trx('refunds')
      .where({ order_id: orderId, source: 'cancellation' })
      .first<RefundRow | undefined>(columns);
    return row && toRefund(row);
  }

  async lock(trx: Knex.Transaction, id: string, orderId: string): Promise<Refund | undefined> {
    const row = await trx('refunds')
      .where({ id, order_id: orderId })
      .forUpdate()
      .first<RefundRow | undefined>(columns);
    return row && toRefund(row);
  }

  /** The caller holds the row lock and has checked that the refund waits for an account. */
  async submitAccount(trx: Knex.Transaction, id: string, account: BankAccount): Promise<Refund> {
    const [row] = await trx('refunds')
      .where({ id, status: 'awaiting_account' })
      .update({
        ...accountColumns(account),
        status: 'requested',
        account_issue: null,
        updated_at: trx.raw('clock_timestamp()'),
      })
      .returning<RefundRow[]>(columns);
    if (!row) throw new Error('Refund changed while it was locked');
    return toRefund(row);
  }
}

function accountColumns({ bankBin, accountNumber, accountName }: BankAccount) {
  return { bank_bin: bankBin, account_number: accountNumber, account_name: accountName };
}

function toRefund({ bankBin, accountNumber, accountName, ...row }: RefundRow): Refund {
  const account =
    bankBin && accountNumber && accountName ? { bankBin, accountNumber, accountName } : null;
  return { ...row, account };
}
