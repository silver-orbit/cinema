import { TicketEmailRepository } from '@/modules/delivery/model/ticket-email.repository';
import { REFUND_MAIL_KINDS, type RefundMailData } from '@/modules/refunds';
import { useTestDb } from '@test/support/database';
import { seedPaidOrder } from '@test/support/factories/orders';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';

const { db } = useTestDb();

it('leaves refund mail in the queue for its own templates', async () => {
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
    transactionRef: null,
  };
  await db('ticket_email_requests').insert(
    REFUND_MAIL_KINDS.map((kind) => ({
      order_id: orderId,
      refund_id: refund!.id,
      kind,
      data,
      idempotency_key: randomUUID(),
    })),
  );

  expect(await new TicketEmailRepository(db).claim()).toBeUndefined();
  expect(await db('ticket_email_requests').select('status', 'attempts')).toEqual(
    REFUND_MAIL_KINDS.map(() => ({ status: 'pending', attempts: 0 })),
  );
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
