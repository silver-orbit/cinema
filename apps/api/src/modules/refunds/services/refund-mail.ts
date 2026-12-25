import type { LatePaymentReason } from '@repo/backend';
import { maskAccountNumber } from '@repo/contracts';
import type { Refund } from '../model/refunds.model';

/** Also the template names, and the refund kinds allowed in `ticket_email_requests`. */
export const REFUND_MAIL_KINDS = [
  'refund-requested',
  'refund-completed',
  'refund-account-needed',
] as const;
export type RefundMailKind = (typeof REFUND_MAIL_KINDS)[number];

/** Facts saved when the refund changed, since it can change again before the mail is sent. */
export type RefundMailData = {
  amount: number;
  percent: number;
  /** Never the full account number. */
  accountNumberMasked: string | null;
  /** Why the last account was refused. Null when the customer has not entered one yet. */
  reason: string | null;
  /** Why the whole receipt is returned. After `additional_payment` the tickets are still valid. */
  latePaymentReason: LatePaymentReason | null;
  transactionRef: string | null;
};
export type RefundMail = {
  orderId: string;
  refundId: string;
  kind: RefundMailKind;
  data: RefundMailData;
};

export function refundMail(
  { id, orderId, amount, percent, account, accountIssue }: Refund,
  kind: RefundMailKind,
  extra: Partial<Pick<RefundMailData, 'latePaymentReason' | 'transactionRef'>> = {},
): RefundMail {
  return {
    orderId,
    refundId: id,
    kind,
    data: {
      amount,
      percent,
      accountNumberMasked: account && maskAccountNumber(account.accountNumber),
      reason: accountIssue,
      latePaymentReason: null,
      transactionRef: null,
      ...extra,
    },
  };
}
