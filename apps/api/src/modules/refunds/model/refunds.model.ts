import type { OrderRefund, ProcessedRefund } from '@/modules/orders';
import {
  maskAccountNumber,
  type BankAccount,
  type RefundMethod,
  type RefundSource,
  type RefundStatus,
} from '@repo/contracts';

export type Refund = {
  id: string;
  orderId: string;
  cinemaId: string;
  source: RefundSource;
  status: RefundStatus;
  method: RefundMethod;
  amount: number;
  percent: number;
  account: BankAccount | null;
  accountIssue: string | null;
  createdAt: Date;
  completedAt: Date | null;
  processedBy: string | null;
  transactionRef: string | null;
  /** Written by staff for staff. */
  note: string | null;
};

export type RefundListFilter = {
  status: readonly RefundStatus[];
  source?: RefundSource;
  cinemaId?: string;
  orderId?: string;
};

/** What the customer may see: never the full account number, operator or bank reference. */
export function refundForOwner({ account, ...refund }: Refund): OrderRefund {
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
    createdAt: refund.createdAt,
    completedAt: refund.completedAt,
  };
}

/** For the read-only order screen, which never shows the bank account. */
export function refundForManager(refund: Refund): ProcessedRefund {
  const { id: refundId, source, status, amount, createdAt, completedAt, processedBy } = refund;
  return { refundId, source, status, amount, createdAt, completedAt, processedBy };
}

/** A cancelled order, returned by its own terms to the account the customer entered. */
export type NewCancellationRefund = {
  orderId: string;
  cinemaId: string;
  amount: number;
  percent: number;
  account: BankAccount;
};

/** Money of one receipt, returned in full. The customer still has to say where to. */
export type NewLatePaymentRefund = {
  orderId: string;
  cinemaId: string;
  paymentEventId: string;
  amount: number;
};
