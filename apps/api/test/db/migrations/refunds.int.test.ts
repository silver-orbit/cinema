import * as refunds from '@/db/migrations/20261224000000_create_refunds';
import * as checkIn from '@/db/migrations/20261224000100_replace_ticket_collection_with_check_in';
import * as audit from '@/db/migrations/20261224000400_add_refund_audit_actions';
import { useTestDb } from '@test/support/database';
import { seedPaidOrder } from '@test/support/factories/orders';
import { makeUserRow } from '@test/support/factories/users';
import { redoRefundMigrations, undoRefundMigrations } from '@test/support/refund-migrations';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';

const { db } = useTestDb();
const account = {
  bank_bin: '970436',
  account_number: '0123456789',
  account_name: 'NGUYEN VAN AN',
};
const cancellation = (order_id: string) => ({
  order_id,
  source: 'cancellation',
  status: 'requested',
  amount: 168_000,
  percent: 80,
  ...account,
});
async function paymentEvent(order_id: string) {
  const event_id = randomUUID();
  await db('payment_events').insert({
    event_id,
    payment_id: randomUUID(),
    order_id,
    fingerprint: 'a'.repeat(64),
    status: 'succeeded',
    amount: 210_000,
    currency: 'VND',
    occurred_at: new Date(),
    outcome: 'refund_pending',
    reason: 'order_expired',
  });
  return event_id;
}

it('goes down and up again with existing orders and restores their cinema', async () => {
  const { orderId, cinemaId } = await seedPaidOrder(db);
  await undoRefundMigrations(db);
  expect(await db.schema.hasTable('refunds')).toBe(false);
  expect(await db.schema.hasColumn('orders', 'tickets_collected_at')).toBe(true);
  await redoRefundMigrations(db);
  expect(await db.schema.hasColumn('orders', 'tickets_collected_at')).toBe(false);
  expect(await db('orders').where({ id: orderId }).pluck('cinema_id')).toEqual([cinemaId]);
});

it('never fills in the cinema or the refund terms of a new order by itself', async () => {
  for (const column of ['cinema_id', 'cancellation_tiers'])
    expect(await db('orders').columnInfo(column)).toMatchObject({
      nullable: false,
      defaultValue: null,
    });
});

it('keeps one cancellation per order and one late refund per receipt', async () => {
  const { orderId } = await seedPaidOrder(db);
  await db('refunds').insert(cancellation(orderId));
  await expect(db('refunds').insert(cancellation(orderId))).rejects.toThrow(
    'refunds_cancellation_key',
  );
  const late = async (payment_event_id: string | null) =>
    db('refunds').insert({
      order_id: orderId,
      source: 'late_payment',
      status: 'awaiting_account',
      amount: 210_000,
      percent: 100,
      payment_event_id,
    });
  const [first, second] = [await paymentEvent(orderId), await paymentEvent(orderId)];
  await late(first);
  await late(second);
  await expect(late(first)).rejects.toThrow('refunds_payment_event_id_key');
  await expect(late(null)).rejects.toThrow('refunds_receipt_check');
  await expect(db.transaction(refunds.down)).rejects.toThrow('Cannot downgrade while refunds');
});

it('never stores a refund without its account, reference or operator', async () => {
  const { orderId } = await seedPaidOrder(db);
  const insert = (row: object) => db('refunds').insert({ ...cancellation(orderId), ...row });
  await expect(insert({ bank_bin: null })).rejects.toThrow('refunds_account_check');
  await expect(insert({ account_issue: 'Wrong number' })).rejects.toThrow('refunds_account_check');
  await expect(insert({ amount: 0 })).rejects.toThrow('refunds_amount_check');

  const operator = makeUserRow();
  await db('users').insert(operator);
  await insert({});
  const complete = (row: object) =>
    db('refunds').update({
      status: 'succeeded',
      completed_at: db.raw('clock_timestamp()'),
      ...row,
    });
  await expect(complete({ transaction_ref: 'FT1' })).rejects.toThrow('refunds_completion_check');
  await expect(complete({ processed_by: operator.id })).rejects.toThrow('refunds_completion_check');
  await complete({ transaction_ref: 'FT1', processed_by: operator.id });
});

it('records who checked a ticket in, together with when', async () => {
  const { orderId, seatIds } = await seedPaidOrder(db);
  const ticket = { order_id: orderId, seat_id: seatIds[0], ticket_code: 'ABCDEFGHJKLMNPQR' };
  await expect(
    db('tickets').insert({ ...ticket, checked_in_at: db.raw('clock_timestamp()') }),
  ).rejects.toThrow('tickets_check_in_check');
  const staff = makeUserRow();
  await db('users').insert(staff);
  await db('tickets').insert(ticket);
  await db('tickets').update({
    checked_in_at: db.raw('clock_timestamp()'),
    checked_in_by: staff.id,
  });
  await expect(db.transaction(checkIn.down)).rejects.toThrow('check-in history');
});

it('accepts refund audit actions only on their own target', async () => {
  const admin = makeUserRow();
  await db('users').insert(admin);
  const log = (action: string, target_type: string) =>
    db('audit_logs').insert({
      actor_id: admin.id,
      action,
      target_type,
      target_id: randomUUID(),
    });
  await log('refund.complete', 'refund');
  await log('refund.fail', 'refund');
  await log('reconciliation.close', 'reconciliation');
  await expect(log('refund.complete', 'user')).rejects.toThrow('audit_logs_action_check');
  await expect(db.transaction(audit.down)).rejects.toThrow('refund audit history');
});
