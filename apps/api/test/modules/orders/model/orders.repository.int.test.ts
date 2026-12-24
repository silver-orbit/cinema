import * as timingMigration from '@/db/migrations/20261222000300_add_order_timing_policy';
import * as migration from '@/db/migrations/20261218000100_create_orders';
import { toCheckout } from '@/modules/orders/http/checkout.dto';
import { OrderClaimsReader } from '@/modules/orders/model/order-claims.reader';
import type { NewOrder } from '@/modules/orders/model/orders.model';
import { OrdersRepository } from '@/modules/orders/model/orders.repository';
import {
  guestOwner,
  newBookingCode,
  newGuestSession,
} from '@/modules/orders/services/order-identity';
import { checkoutBill } from '@/modules/orders/services/order.policy';
import { checkoutSchema } from '@repo/contracts';
import { useTestDb } from '@test/support/database';
import { createOrderFixture, seedCheckout } from '@test/support/factories/orders';
import { makeUserRow } from '@test/support/factories/users';
import { randomUUID } from 'node:crypto';
import { beforeEach, expect, it } from 'vitest';

const { db } = useTestDb();
const repo = new OrdersRepository(db);
let data: NewOrder;
beforeEach(async () => {
  data = (await createOrderFixture(db)).order;
});
const create = async (order = data) => {
  const created = await db.transaction((trx) => repo.with(trx).create(order));
  if (!created) throw new Error('Expected a new order');
  return created;
};
const readOwned = (id: string, owner: NewOrder) =>
  db.transaction((trx) => repo.with(trx).findOwned(id, owner));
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

it('uses one database instant at insert and rejects a stale confirmation at the write', async () => {
  const created = await create();
  expect(created.expiresAt.getTime() - created.createdAt.getTime()).toBe(180000);
  await past(created.id);
  await db.transaction(async (trx) => {
    const orders = repo.with(trx);
    await orders.lockOwnedDetail(created.id, data);
    expect(await orders.confirmPending(created, data.salesCloseAt)).toBeUndefined();
  });
  expect(await readOwned(created.id, data)).toMatchObject({
    version: 1,
    status: 'pending',
    confirmedAt: null,
  });
});

it('reads the original bill for its owner only and excludes private fields', async () => {
  const order = await create();
  await db('concessions').update({ name: 'New name', price: 0 });
  expect(await readOwned(order.id, another())).toBeUndefined();
  const bill = toCheckout(checkoutBill((await readOwned(order.id, data))!, new Date()));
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
    await db.transaction((trx) => repo.with(trx).findRetry(data, data.idempotencyKey)),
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
  const original = (await readOwned(id, data))!;
  expect(checkoutBill(original, new Date()).status).toBe('expired');
  expect(original.status).toBe('pending');
  await db.transaction(async (trx) => {
    expect(await repo.with(trx).expireForShowtime(data.showtimeId)).toBe(1);
    expect(await repo.with(trx).expireForShowtime(data.showtimeId)).toBe(0);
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
  expect(await db.transaction((trx) => repo.with(trx).expireForShowtime(data.showtimeId))).toBe(0);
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

it('guards a pending write by owner, version and deadline', async () => {
  const order = await create();
  const cancel = (version: number) =>
    db.transaction(async (trx) => {
      const orders = repo.with(trx);
      expect(await orders.lockOwnedDetail(order.id, another())).toBeUndefined();
      const locked = await orders.lockOwnedDetail(order.id, data);
      expect(locked).toMatchObject({ id: order.id });
      return orders.cancelPending({ ...locked!, version });
    });
  expect(await cancel(2)).toBe(0);
  await past(order.id);
  expect(await cancel(1)).toBe(0);
});
it.each(['pending', 'expired'] as const)('reuses the same %s checkout fixture', async (status) => {
  const id = await seedCheckout(db, data, status);
  expect(await seedCheckout(db, data, status)).toBe(id);
  expect(await readOwned(id, data)).toMatchObject({ status });
  expect(await db('orders')).toHaveLength(1);
});

it('preserves the original bill on upgrade and prevents downgrading open standard orders', async () => {
  const order = await create();
  expect(order.timingPolicy).toBe('standard');
  await expect(db.transaction(timingMigration.down)).rejects.toThrow('Cannot downgrade');
  await db.transaction(async (trx) => {
    await trx('orders').update({ timing_policy: 'legacy' });
    await timingMigration.down(trx);
    await timingMigration.up(trx);
    const old = await repo.with(trx).findOwnedState(order.id, data);
    expect(old).toMatchObject({ timingPolicy: 'legacy', expiresAt: order.expiresAt });
  });
});

it('guards the exclusive online cutoff in the insert itself', async () => {
  await expect(
    db.transaction((trx) =>
      repo.with(trx).create({ ...data, salesCloseAt: new Date(Date.now() + 9 * 60_000) }),
    ),
  ).resolves.toBeUndefined();
  expect(await db('orders')).toHaveLength(0);
  expect(await db('order_seats')).toHaveLength(0);
});
