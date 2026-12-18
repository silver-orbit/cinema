import { randomUUID } from 'node:crypto';
import { expect, it, beforeEach } from 'vitest';
import { checkoutSchema } from '@repo/contracts';
import { OrderClaimsReader } from '@/modules/orders';
import { OrdersRepository } from '@/modules/orders/model/orders.repository';
import type { NewOrder } from '@/modules/orders/model/orders.model';
import { toCheckout } from '@/modules/orders/services/order.policy';
import {
  guestOwner,
  newGuestSession,
  newBookingCode,
} from '@/modules/orders/services/order-identity';
import * as migration from '@/db/migrations/20261218000100_create_orders';
import { useTestDb } from '@test/support/database';
import { createOrderFixture, seedCheckout } from '@test/support/factories/orders';
import { makeUserRow } from '@test/support/factories/users';

const { db } = useTestDb();
const repo = new OrdersRepository(db);
let data: NewOrder;
beforeEach(async () => {
  data = (await createOrderFixture(db)).order;
});
const create = (order = data) => db.transaction((trx) => repo.create(trx, order));
const another = () => ({
  ...data,
  ...guestOwner(newGuestSession()),
  bookingCode: newBookingCode(),
  idempotencyKey: randomUUID(),
});
const claims = () => db.transaction((trx) => new OrderClaimsReader().claims(trx, data.showtimeId));
const past = async (id: string) =>
  db('orders')
    .where({ id })
    .update({
      created_at: db.raw("now() - interval '10 minutes'"),
      expires_at: db.raw("now() - interval '1 minute'"),
    });

it('reads the original bill for its owner only and excludes private fields', async () => {
  const order = await create();
  await db('concessions').update({ name: 'New name', price: 0 });
  expect(await repo.findOwned(order.id, another())).toBeUndefined();
  const bill = toCheckout((await repo.findOwned(order.id, data))!, new Date());
  expect(checkoutSchema.parse(bill)).toEqual(bill);
  expect(bill).toMatchObject({
    totalAmount: 210000,
    version: 1,
    status: 'pending',
    items: [
      { kind: 'seat', quantity: 1, maxOccupancy: 2, lineAmount: 150000 },
      { kind: 'concession', label: 'Cola', lineAmount: 60000 },
    ],
  });
  expect(
    await db.transaction((trx) => repo.findRetry(trx, data, data.idempotencyKey)),
  ).toMatchObject({ id: order.id });
  await expect(db.transaction(migration.down)).rejects.toThrow('Cannot downgrade');
});

it('arbitrates concurrent inserts for one seat even without an application lock', async () => {
  const result = await Promise.allSettled([create(), create(another())]);
  expect(result.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(result.find((r) => r.status === 'rejected')).toMatchObject({
    reason: { code: '23505', constraint: 'order_seats_occupied_key' },
  });
  for (const table of ['orders', 'order_seats', 'order_concessions'])
    expect(await db(table).select()).toHaveLength(1);
});

it('releases expired seats atomically, keeping history and retry keys', async () => {
  const { id } = await create();
  expect(await claims()).toEqual({ activeHolds: 1, activeOrders: 0 });
  await past(id);
  expect(await claims()).toEqual({ activeHolds: 0, activeOrders: 0 });
  const original = (await repo.findOwned(id, data))!;
  expect(toCheckout(original, new Date()).status).toBe('expired');
  expect(original.status).toBe('pending');
  await db.transaction(async (trx) => {
    expect(await repo.expireForShowtime(trx, data.showtimeId)).toBe(1);
    expect(await repo.expireForShowtime(trx, data.showtimeId)).toBe(0);
  });
  await expect(create({ ...data, bookingCode: newBookingCode() })).rejects.toMatchObject({
    constraint: 'orders_guest_retry_key',
  });
  await create(another());
  expect(await db('order_seats').whereNull('released_at')).toHaveLength(1);
  expect(await db('order_seats').whereNotNull('released_at')).toHaveLength(1);
});

it('protects pending payments through reconciliation and paid seats beyond expiry', async () => {
  const { id } = await create();
  await db('orders')
    .where({ id })
    .update({
      status: 'pending_payment',
      created_at: db.raw("now()-interval '6 minutes'"),
      confirmed_at: db.raw("now()-interval '5 minutes'"),
      payment_expires_at: db.raw("now()-interval '1 second'"),
    });
  expect(await claims()).toEqual({ activeHolds: 0, activeOrders: 1 });
  await db('orders')
    .where({ id })
    .update({
      status: 'paid',
      paid_at: db.raw("now()-interval '5 seconds'"),
      expires_at: db.fn.now(),
    });
  expect(await db.transaction((trx) => repo.expireForShowtime(trx, data.showtimeId))).toBe(0);
  expect(await claims()).toEqual({ activeHolds: 0, activeOrders: 1 });
  await expect(create(another())).rejects.toMatchObject({ constraint: 'order_seats_occupied_key' });
});

it('prevents a second open bill per owner, and mixed guest and customer identities', async () => {
  const user = makeUserRow();
  await db('users').insert(user);
  const { id } = await create();
  await expect(db('orders').where({ id }).update({ user_id: user.id })).rejects.toMatchObject({
    constraint: 'orders_owner_check',
  });
  await expect(
    create({ ...data, bookingCode: newBookingCode(), idempotencyKey: randomUUID() }),
  ).rejects.toMatchObject({ constraint: 'orders_guest_open_key' });
  await db('orders').where({ id }).update({ user_id: user.id, guest_session_hash: null });
  await expect(
    create({ ...another(), userId: user.id, guestSessionHash: null }),
  ).rejects.toMatchObject({ constraint: 'orders_customer_open_key' });
});

it('rolls back invalid layouts and failures on the final concession line', async () => {
  await expect(
    create({ ...data, seats: [{ ...data.seats[0]!, layoutId: randomUUID() }] }),
  ).rejects.toMatchObject({ code: '23503' });
  await expect(
    create({ ...data, concessions: [{ ...data.concessions[0]!, concessionId: randomUUID() }] }),
  ).rejects.toMatchObject({ code: '23503' });
  expect(await db('orders')).toHaveLength(0);
  expect(await db('order_seats')).toHaveLength(0);
});

it('rejects invalid state transitions and unpaired collection fields', async () => {
  await create();
  for (const patch of [
    { status: 'paid' },
    { status: 'pending_payment' },
    { status: 'cancelled' },
    { version: 0 },
    { tickets_collected_at: new Date() },
    { concessions_collected_at: new Date() },
  ])
    await expect(db('orders').update(patch)).rejects.toMatchObject({ code: '23514' });
});

it('guards an edit by version, owner, status and deadline', async () => {
  const order = await create();
  const lock = (owner: NewOrder, version: number) =>
    db.transaction((trx) => repo.lockPending(trx, order.id, owner, version));
  expect(await lock(data, 1)).toMatchObject({ id: order.id });
  expect(await lock(another(), 1)).toBeUndefined();
  expect(await lock(data, 2)).toBeUndefined();
  await past(order.id);
  expect(await lock(data, 1)).toBeUndefined();
});

it.each(['pending', 'expired'] as const)('reuses the same %s checkout fixture', async (status) => {
  const id = await seedCheckout(db, data, status);
  expect(await seedCheckout(db, data, status)).toBe(id);
  expect(await repo.findOwned(id, data)).toMatchObject({ status });
  expect(await db('orders')).toHaveLength(1);
});
