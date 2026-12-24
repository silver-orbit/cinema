import type { BankAccount, RefundMethod, RefundSource, RefundStatus } from '@repo/contracts';

export type Refund = {
  id: string;
  orderId: string;
  source: RefundSource;
  status: RefundStatus;
  method: RefundMethod;
  amount: number;
  percent: number;
  account: BankAccount | null;
  accountIssue: string | null;
  createdAt: Date;
  completedAt: Date | null;
};

/** Money of one receipt, returned in full. The customer still has to say where to. */
export type NewLatePaymentRefund = {
  orderId: string;
  cinemaId: string;
  paymentEventId: string;
  amount: number;
};
