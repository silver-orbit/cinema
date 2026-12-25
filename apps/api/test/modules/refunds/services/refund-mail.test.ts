import type { Refund } from '@/modules/refunds/model/refunds.model';
import { refundMail } from '@/modules/refunds/services/refund-mail';
import { expect, it } from 'vitest';

const refund: Refund = {
  id: 'refund-1',
  orderId: 'order-1',
  cinemaId: 'cinema-1',
  source: 'cancellation',
  status: 'requested',
  method: 'manual',
  amount: 184_000,
  percent: 80,
  account: { bankBin: '970436', accountNumber: '0123456789', accountName: 'NGUYEN VAN AN' },
  accountIssue: null,
  createdAt: new Date('2026-12-24T03:00:00.000Z'),
  completedAt: null,
  processedBy: null,
  transactionRef: null,
  note: null,
};

it('never puts the full account number in a mail', () => {
  const mail = refundMail(refund, 'refund-completed', { transactionRef: 'FT26358123456' });
  expect(mail).toEqual({
    orderId: 'order-1',
    refundId: 'refund-1',
    kind: 'refund-completed',
    data: {
      amount: 184_000,
      percent: 80,
      accountNumberMasked: '******6789',
      reason: null,
      latePaymentReason: null,
      transactionRef: 'FT26358123456',
    },
  });
  expect(JSON.stringify(mail)).not.toContain('0123456789');
});

it('keeps why staff refused an account apart from why a late payment is returned', () => {
  const waiting = { ...refund, account: null, status: 'awaiting_account' } as const;
  expect(
    refundMail({ ...waiting, accountIssue: 'No such account' }, 'refund-account-needed').data,
  ).toMatchObject({ reason: 'No such account', latePaymentReason: null });
  expect(
    refundMail(waiting, 'refund-account-needed', { latePaymentReason: 'additional_payment' }).data,
  ).toMatchObject({ reason: null, latePaymentReason: 'additional_payment' });
});
