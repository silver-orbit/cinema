import type { HistoryScope } from '@/modules/orders';
import type { Db } from '@repo/backend/database';
import type { BankAccount, RefundView, RequestRefund } from '@repo/contracts';
import type { RefundsRepository } from '../model/refunds.repository';
import { RefundException } from '../refunds.errors';
import { refundMail } from './refund-mail';
import { toRefundView } from './refund-views.reader';
import type { RefundableOrders, RefundMailQueue } from './refunds.ports';

export class RefundRequestsService {
  constructor(
    private readonly db: Db,
    private readonly refunds: RefundsRepository,
    private readonly orders: RefundableOrders,
    private readonly mail: RefundMailQueue,
  ) {}

  /**
   * Cancels a paid order, releases its seats and queues the refund, all or nothing. Repeating the
   * request returns the first refund and never changes its account.
   */
  request(
    scope: HistoryScope,
    orderId: string,
    { version, account }: RequestRefund,
  ): Promise<RefundView> {
    return this.db.transaction(async (trx) => {
      const cancelled = await this.orders.cancelPaid(trx, scope, orderId, version);
      if (!cancelled) {
        const existing = await this.refunds.findCancellation(trx, orderId);
        if (!existing) throw new Error('Cancelled paid order has no refund');
        return toRefundView(existing);
      }
      const refund = await this.refunds.createCancellation(trx, { ...cancelled, account });
      await this.mail.enqueueRefund(trx, refundMail(refund, 'refund-requested'));
      return toRefundView(refund);
    });
  }

  /** For money that arrived late, or after staff reported a wrong account. */
  submitAccount(
    scope: HistoryScope,
    orderId: string,
    refundId: string,
    account: BankAccount,
  ): Promise<RefundView> {
    return this.db.transaction(async (trx) => {
      const mine = await this.orders.owns(trx, scope, orderId);
      const refund = mine && (await this.refunds.lock(trx, refundId, orderId));
      if (!refund) throw new RefundException('REFUND.NOT_FOUND', 'Refund not found');
      if (refund.status !== 'awaiting_account')
        throw new RefundException('REFUND.INVALID_STATUS', 'This refund already has an account');
      return toRefundView(await this.refunds.submitAccount(trx, refundId, account));
    });
  }
}
