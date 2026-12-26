import type { BankAccount, RefundStatus } from '@repo/contracts';
import type { Knex } from 'knex';
import type {
  NewCancellationRefund,
  NewLatePaymentRefund,
  Refund,
  RefundListFilter,
} from './refunds.model';

type RefundRow = Omit<Refund, 'account'> & {
  bankBin: string | null;
  accountNumber: string | null;
  accountName: string | null;
};
const columns = [
  'id',
  'order_id as orderId',
  'cinema_id as cinemaId',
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
  'transaction_ref as transactionRef',
  'note',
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

  async findStatus(trx: Knex.Transaction, id: string): Promise<RefundStatus | undefined> {
    const row = await trx('refunds')
      .where({ id })
      .first<{ status: RefundStatus } | undefined>('status');
    return row?.status;
  }

  async lock(trx: Knex.Transaction, id: string, orderId: string): Promise<Refund | undefined> {
    const row = await trx('refunds')
      .where({ id, order_id: orderId })
      .forUpdate()
      .first<RefundRow | undefined>(columns);
    return row && toRefund(row);
  }

  /** Oldest first, so the customer who waited longest comes first. */
  async list(
    trx: Knex.Transaction,
    scope: string | undefined,
    { status, source, cinemaId, orderId }: RefundListFilter,
    page: { limit: number; offset: number },
  ) {
    const query = trx('refunds').whereIn('status', status);
    if (scope) query.where({ cinema_id: scope });
    if (cinemaId) query.where({ cinema_id: cinemaId });
    if (source) query.where({ source });
    if (orderId) query.where({ order_id: orderId });
    const rows = await query
      .clone()
      .orderBy(['created_at', 'id'])
      .limit(page.limit)
      .offset(page.offset)
      .select<RefundRow[]>(columns);
    const total = await query.clone().count<{ count: string }>({ count: '*' }).first();
    return { rows: rows.map(toRefund), total: Number(total?.count ?? 0) };
  }

  /** `scope` is the cinema of the staff member; undefined for an admin. */
  async findForStaff(
    trx: Knex.Transaction,
    id: string,
    scope: string | undefined,
    { lock = false } = {},
  ): Promise<Refund | undefined> {
    const query = trx('refunds').where({ id });
    if (scope) query.where({ cinema_id: scope });
    if (lock) query.forUpdate();
    const row = await query.first<RefundRow | undefined>(columns);
    return row && toRefund(row);
  }

  complete(
    trx: Knex.Transaction,
    id: string,
    input: { transactionRef: string; note: string | null; processedBy: string },
  ): Promise<Refund> {
    const now = trx.raw('clock_timestamp()');
    return this.updateRequested(trx, id, {
      status: 'succeeded',
      transaction_ref: input.transactionRef,
      note: input.note,
      processed_by: input.processedBy,
      completed_at: now,
    });
  }

  /** Keeps the wrong account until the customer sends another one. */
  reportWrongAccount(trx: Knex.Transaction, id: string, reason: string): Promise<Refund> {
    return this.updateRequested(trx, id, { status: 'awaiting_account', account_issue: reason });
  }

  /** The caller holds the row lock and has checked the status; the condition repeats it. */
  private async updateRequested(trx: Knex.Transaction, id: string, change: object) {
    const [row] = await trx('refunds')
      .where({ id, status: 'requested' })
      .update({ ...change, updated_at: trx.raw('clock_timestamp()') })
      .returning<RefundRow[]>(columns);
    if (!row) throw new Error('Refund changed while it was locked');
    return toRefund(row);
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
