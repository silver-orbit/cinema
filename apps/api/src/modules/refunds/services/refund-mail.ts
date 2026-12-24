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
  transactionRef: string | null;
};
export type RefundMail = {
  orderId: string;
  refundId: string;
  kind: RefundMailKind;
  data: RefundMailData;
};
