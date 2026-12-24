import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import * as migration from '@/db/migrations/20261222000100_booking_delivery';
import { makeUserRow } from '@test/support/factories/users';
import { useTestDb } from '@test/support/database';
import { createOrderFixture, seedCheckout } from '@test/support/factories/orders';
import { redoRefundMigrations, undoRefundMigrations } from '@test/support/refund-migrations';

const { db } = useTestDb();

function event(orderId: string) {
  return {
    event_id: randomUUID(),
    payment_id: randomUUID(),
    order_id: orderId,
    amount: 210000,
    status: 'succeeded',
    currency: 'VND',
    occurred_at: new Date(),
    fingerprint: 'a'.repeat(64),
    outcome: 'applied',
  };
}

async function fixture(status: 'paid' | 'pending_payment' = 'paid') {
  const { order } = await createOrderFixture(db);
  const first = order.seats[0]!;
  const seatId = randomUUID();
  await db('seat_types').insert({ code: 'TRIPLE', name: 'Triple', width: 3, max_occupancy: 3 });
  await db('seats').insert({
    id: seatId,
    layout_id: first.layoutId,
    seat_type_code: 'TRIPLE',
    row_label: 'B',
    column_number: 1,
    x: 0,
    y: 1,
  });
  order.seats.push({
    ...first,
    seatId,
    seatLabel: 'B1',
    seatTypeCode: 'TRIPLE',
    maxOccupancy: 3,
    unitAmount: 200000,
  });
  order.totalAmount += 200000;
  const id = await seedCheckout(db, order, 'pending');
  await db('orders')
    .where({ id })
    .update({
      status,
      confirmed_at: db.raw('statement_timestamp()'),
      paid_at: status === 'paid' ? db.raw('statement_timestamp()') : null,
      payment_expires_at: db.raw('expires_at'),
    });
  return {
    payment: { ...event(id), amount: order.totalAmount },
    tickets: ['ABCDEFGHJKLMNPQR', '23456789ABCDEFGH'].map((ticket_code, index) => ({
      order_id: id,
      seat_id: order.seats[index]!.seatId,
      ticket_code,
    })),
    mail: { order_id: id, kind: 'initial', idempotency_key: randomUUID() },
  };
}

it.each(['pending', 'pending_payment', 'paid', 'expired'])(
  'preserves old %s bills without replay',
  async (status) => {
    const { order } = await createOrderFixture(db);
    const id = await seedCheckout(db, order, status === 'expired' ? 'expired' : 'pending');
    if (status === 'pending_payment' || status === 'paid') {
      await db('orders')
        .where({ id })
        .update({
          status,
          confirmed_at: db.raw('statement_timestamp()'),
          payment_expires_at: db.raw('expires_at'),
          paid_at: status === 'paid' ? db.raw('statement_timestamp()') : null,
        });
    }
    await undoRefundMigrations(db);
    await db.transaction(migration.down);
    const before = await db('orders').where({ id }).first<{ id: string }>();
    await db.transaction(migration.up);
    expect(await db('orders').where({ id }).first()).toEqual(before);
    for (const table of ['tickets', 'ticket_email_requests', 'payment_events'])
      expect(await db(table)).toHaveLength(0);
    await db.transaction(migration.down);
    await db.transaction(migration.up);
    await redoRefundMigrations(db);
    expect(await db('orders').where({ id }).first('cinema_id', 'cancellation_tiers')).toEqual({
      cinema_id: order.cinemaId,
      cancellation_tiers: [{ hours: 24, percent: 80 }],
    });
  },
);

it('allows only one ticket per physical seat, including couple and triple seats', async () => {
  const { tickets } = await fixture();
  const first = tickets[0]!;
  await expect(db('tickets').insert({ ...first, seat_id: randomUUID() })).rejects.toMatchObject({
    code: '23503',
  });
  await expect(db('tickets').insert({ ...first, ticket_code: 'invalid' })).rejects.toMatchObject({
    code: '23514',
  });
  await db('tickets').insert(first);
  const second = tickets[1]!;
  await expect(
    db('tickets').insert({ ...second, ticket_code: first.ticket_code }),
  ).rejects.toMatchObject({ code: '23505' });
  await db('tickets').insert(second);
  for (const seat of tickets) {
    await expect(
      db('tickets').insert({ ...seat, ticket_code: '7KDMP3RXN8TVW2HF' }),
    ).rejects.toMatchObject({ code: '23505' });
  }
  expect(await db('tickets')).toHaveLength(2);
  await expect(db.transaction(migration.down)).rejects.toThrow('Cannot downgrade');
});

it('records unknown orders for review but applies an order and payment at most once', async () => {
  const p = event(randomUUID());
  const review = { ...p, outcome: 'review', reason: 'unknown_order' };
  await db('payment_events').insert(review);
  await expect(db('payment_events').insert(review)).rejects.toMatchObject({ code: '23505' });
  const { payment } = await fixture();
  await db('payment_events').insert(payment);
  for (const next of [
    event(payment.order_id),
    { ...event(randomUUID()), payment_id: payment.payment_id },
  ]) {
    await expect(db('payment_events').insert(next)).rejects.toMatchObject({ code: '23505' });
  }
  await expect(
    db('payment_events').insert({ ...event(randomUUID()), status: 'failed' }),
  ).rejects.toMatchObject({ code: '23514' });
  await expect(db.transaction(migration.down)).rejects.toThrow('Cannot downgrade');
});

it('deduplicates initial email and each resend independently', async () => {
  const { mail } = await fixture();
  await db('ticket_email_requests').insert(mail);
  await expect(
    db('ticket_email_requests').insert({ ...mail, idempotency_key: randomUUID() }),
  ).rejects.toMatchObject({ code: '23505' });
  const resend = { ...mail, kind: 'resend', idempotency_key: randomUUID() };
  await db('ticket_email_requests').insert(resend);
  await expect(db('ticket_email_requests').insert(resend)).rejects.toMatchObject({ code: '23505' });
  await expect(db('ticket_email_requests').update({ status: 'accepted' })).rejects.toMatchObject({
    code: '23514',
  });
  await expect(db.transaction(migration.down)).rejects.toThrow('Cannot downgrade');
});

it('rolls back a partial issue and admits one concurrent set of tickets and email', async () => {
  const { tickets, payment, mail } = await fixture('pending_payment');
  const issue = (partial: boolean) =>
    db.transaction(async (trx) => {
      await trx('orders')
        .where({ id: payment.order_id })
        .update({ status: 'paid', paid_at: trx.raw('clock_timestamp()') });
      await trx('tickets').insert(partial ? tickets.slice(0, 1) : tickets);
      await trx('payment_events').insert(payment);
      await trx('ticket_email_requests').insert(mail);
      if (partial) throw new Error('Incomplete set');
    });
  await expect(issue(true)).rejects.toThrow('Incomplete set');
  expect(await db('orders').where({ id: payment.order_id }).first()).toMatchObject({
    status: 'pending_payment',
    paid_at: null,
  });
  for (const table of ['tickets', 'payment_events', 'ticket_email_requests'])
    expect(await db(table)).toHaveLength(0);
  const results = await Promise.allSettled([issue(false), issue(false)]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.find((r) => r.status === 'rejected')).toMatchObject({
    reason: { code: '23505' },
  });
  expect(await db('tickets')).toHaveLength(2);
  expect(await db('payment_events')).toHaveLength(1);
  expect(await db('ticket_email_requests')).toHaveLength(1);
});

it('indexes only guest history and keeps a customer with the same email out of lookup', async () => {
  const { order } = await createOrderFixture(db);
  const id = await seedCheckout(db, order, 'expired');
  const user = makeUserRow({ email: order.contactEmail });
  await db('users').insert({ ...user, role: 'customer' });
  await seedCheckout(
    db,
    {
      ...order,
      userId: user.id,
      guestSessionHash: null,
      bookingCode: '7KDM3RXN8T',
      idempotencyKey: randomUUID(),
    },
    'pending',
  );
  expect(
    await db('orders')
      .where({ contact_email: order.contactEmail })
      .whereNotNull('guest_session_hash')
      .pluck('id'),
  ).toEqual([id]);
  const index = await db('pg_indexes')
    .withSchema('pg_catalog')
    .whereRaw('schemaname = current_schema()')
    .where({ indexname: 'orders_guest_history_idx' })
    .first<{ indexdef: string }>('indexdef');
  expect(index?.indexdef).toContain(
    '(contact_email, created_at DESC, id DESC) WHERE (guest_session_hash IS NOT NULL)',
  );
});
