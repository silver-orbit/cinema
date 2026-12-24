import { RefundsRepository } from './model/refunds.repository';
import { LatePaymentRefundsService } from './services/late-payment-refunds.service';
import type { RefundMailQueue } from './services/refunds.ports';

export function createRefundsModule(mail: RefundMailQueue) {
  const refunds = new RefundsRepository();
  return { latePayments: new LatePaymentRefundsService(refunds, mail) };
}
