import { TicketEmailRepository } from '@/modules/delivery/model/ticket-email.repository';
import { REFUND_MAIL_KINDS, type RefundMailData } from '@/modules/refunds';
import { useTestDb } from '@test/support/database';
import { seedPaidOrder } from '@test/support/factories/orders';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';

const { db } = useTestDb();

it('leaves refund mail in the queue for its own templates', async () => {
  const { orderId } = await seedPaidOrder(db);
  const [refund] = await db('refunds')
    .insert({
      order_id: orderId,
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
