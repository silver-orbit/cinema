import type { LatePaymentReceipt, LatePaymentRefunds } from '@/modules/orders';
import type { Knex } from 'knex';
import type { RefundsRepository } from '../model/refunds.repository';
import { refundMail } from './refund-mail';
import type { RefundMailQueue } from './refunds.ports';

/** Returns money that no order can use, and asks the customer for a bank account. */
export class LatePaymentRefundsService implements LatePaymentRefunds {
  constructor(
    private readonly refunds: RefundsRepository,
    private readonly mail: RefundMailQueue,
  ) {}

  async createForReceipt(trx: Knex.Transaction, { reason, ...receipt }: LatePaymentReceipt) {
    const refund = await this.refunds.createLatePayment(trx, receipt);
    const mail = refundMail(refund, 'refund-account-needed', { latePaymentReason: reason });
    await this.mail.enqueueRefund(trx, mail);
  }
}
