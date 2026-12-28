import { TicketEmailRepository } from '@/modules/delivery/model/ticket-email.repository';
import { REFUND_MAIL_KINDS, type RefundMailData } from '@/modules/refunds';
import { useTestDb } from '@test/support/database';
import { seedPaidOrder } from '@test/support/factories/orders';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';

const { db } = useTestDb();

it('claims queued refund mail with its refundId and snapshot data', async () => {
  const { orderId, cinemaId } = await seedPaidOrder(db);
  const [refund] = await db('refunds')
    .insert({
      order_id: orderId,
      cinema_id: cinemaId,
      source: 'cancellation',
      status: 'requested',
      amount: 168_000,
      percent: 80,
      bank_bin: '970436',
      account_number: '0123456789',
      account_name: 'NGUYEN VAN AN',
    })
    .returning<{ id: string }[]>('id');
  const data: RefundMailData = {
    amount: 168_000,
    percent: 80,
    accountNumberMasked: '******6789',
    reason: null,
    latePaymentReason: null,
    transactionRef: null,
  };
  const queue = new TicketEmailRepository(db);
  await db.transaction(async (trx) => {
    for (const kind of REFUND_MAIL_KINDS)
      await queue.enqueueRefund(trx, { orderId, refundId: refund!.id, kind, data });
  });

  const claimed = [];
  for (let i = 0; i < REFUND_MAIL_KINDS.length; i++) {
    claimed.push(await queue.claim());
  }
  expect(claimed.map((row) => row?.kind)).toEqual([...REFUND_MAIL_KINDS]);
  for (const row of claimed) {
    expect(row).toMatchObject({ orderId, refundId: refund!.id, data, attempts: 1 });
  }
  expect(await queue.claim()).toBeUndefined();
});

it('ties refund mail, and only refund mail, to a refund and its data', async () => {
  const { orderId } = await seedPaidOrder(db);
  const insert = (row: object) =>
    db('ticket_email_requests').insert({
      order_id: orderId,
      idempotency_key: randomUUID(),
      ...row,
    });
  await expect(insert({ kind: 'refund-requested', data: {} })).rejects.toThrow(
    'ticket_email_requests_refund_check',
  );
  await expect(insert({ kind: 'resend', data: {} })).rejects.toThrow(
    'ticket_email_requests_refund_check',
  );
});
