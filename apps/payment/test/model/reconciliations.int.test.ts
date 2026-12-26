import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import * as migration from '@/db/migrations/20261222000200_create_reconciliations';
import { openReconciliation, ReconciliationsRepository } from '@/model/reconciliations.repository';
import {
  ReconciliationAlreadyClosedException,
  ReconciliationNotFoundException,
} from '@/payments.errors';
import { ReconciliationsService } from '@/services/reconciliations.service';
import { createLogger } from '@repo/backend';
import { loadEnv, SERVICE_NAME } from '@/config';
import { TEST_API_SERVICE_PUBLIC_KEY } from '../helpers';
import { useTestDb } from '../support/database';

const { db } = useTestDb();
const open = (id: string, reason: string) =>
  db.transaction((trx) => openReconciliation(trx, id, reason));
async function seed(amount: number | null, matched = true) {
  const order_id = matched ? randomUUID() : null;
  const payment_id = matched ? randomUUID() : null;
  const id = randomUUID();
  if (matched)
    await db('payments').insert({
      id: payment_id,
      order_id,
      provider: 'mock',
      amount: 230000,
      expires_at: new Date(),
    });
  await db('provider_events').insert({
    id,
    provider: 'mock',
    provider_event_id: randomUUID(),
    order_id,
    payment_id,
    amount,
    currency: 'VND',
    payload: {},
  });
  return { id, order_id, payment_id };
}

it.each([
  [200000, 'partial_amount'],
  [240000, 'amount_mismatch'],
  [230000, 'paid_after_expiry'],
] as const)('snapshots a %i VND receipt once', async (amount, reason) => {
  const event = await seed(amount);
  const [id, replay] = await Promise.all([open(event.id, reason), open(event.id, reason)]);
  expect(replay).toBe(id);
  const cases = await db('reconciliations').select();
  expect(cases).toHaveLength(1);
  expect(cases[0]).toMatchObject({
    id,
    event_id: event.id,
    payment_id: event.payment_id,
    order_id: event.order_id,
    expected_amount: 230000,
    received_amount: amount,
    reason,
    status: 'pending',
    resolution: null,
    resolved_by: null,
    resolved_at: null,
  });
});

it('preserves an unknown amount and an unmatched event without inventing zero', async () => {
  const event = await seed(null, false);
  await open(event.id, 'incomplete_event_data');
  expect(await db('reconciliations').first()).toMatchObject({
    payment_id: null,
    order_id: null,
    expected_amount: null,
    received_amount: null,
  });
  await expect(open(randomUUID(), 'payment_not_found')).rejects.toThrow('Missing provider event');
});

it('does not allow a different payment or order to be attached to the case', async () => {
  const event = await seed(300000);
  const other = await seed(300000);
  await expect(
    db('reconciliations').insert({
      event_id: event.id,
      reason: 'amount_mismatch',
      payment_id: other.payment_id,
      order_id: other.order_id,
    }),
  ).rejects.toMatchObject({ code: '23503' });
});

it.each(['resolved', 'dismissed'])(
  'requires a decision and actor for %s and preserves it on retry',
  async (status) => {
    const event = await seed(0);
    const id = await open(event.id, 'partial_amount');
    const cases = () => db('reconciliations').where({ id });
    const actor = randomUUID();
    for (const patch of [
      { status },
      { status, resolved_by: actor, resolved_at: new Date(), resolution: ' ' },
      { resolution: 'closed' },
    ])
      await expect(cases().update(patch)).rejects.toMatchObject({ code: '23514' });
    await cases().update({
      status,
      resolved_by: actor,
      resolved_at: db.raw('clock_timestamp()'),
      resolution: 'verified',
      note: 'Checked manually',
    });
    expect(await open(event.id, 'duplicate')).toBe(id);
    expect(await cases().first()).toMatchObject({
      status,
      reason: 'partial_amount',
      resolved_by: actor,
      note: 'Checked manually',
    });
    await expect(db.transaction(migration.down)).rejects.toThrow('Cannot downgrade');
  },
);

it('rolls back case creation with its caller and migrates without replaying old events', async () => {
  const event = await seed(50000);
  await expect(
    db.transaction(async (trx) => {
      await openReconciliation(trx, event.id, 'partial_amount');
      throw new Error('Abort processing');
    }),
  ).rejects.toThrow('Abort processing');
  await db.transaction(migration.down);
  await db.transaction(migration.up);
  expect(await db('reconciliations')).toHaveLength(0);
  expect(await db('provider_events')).toHaveLength(1);
});

it('checks the order even when the case has no payment', async () => {
  const event = await seed(230000, false);
  const orderId = randomUUID();
  const row = {
    event_id: event.id,
    payment_id: null,
    order_id: orderId,
    reason: 'payment_not_found',
  };

  await expect(db('reconciliations').insert(row)).rejects.toMatchObject({ code: '23503' });
  await db('provider_events').where({ id: event.id }).update({ order_id: orderId });
  const id = await open(event.id, row.reason);
  expect(await db('reconciliations').where({ id }).first()).toMatchObject(row);
  await expect(
    db('reconciliations').where({ id }).update({ order_id: randomUUID() }),
  ).rejects.toMatchObject({ code: '23503' });
});

it('rejects a mismatched payment even when the order matches', async () => {
  const event = await seed(230000);
  const other = await seed(230000);
  await expect(
    db('reconciliations').insert({
      event_id: event.id,
      payment_id: other.payment_id,
      order_id: event.order_id,
      reason: 'amount_mismatch',
    }),
  ).rejects.toMatchObject({ code: '23503' });
});

it('serializes concurrent closes so only one admin succeeds and the second gets already closed', async () => {
  const logger = createLogger(
    loadEnv({
      NODE_ENV: 'test',
      PAYMENT_PROVIDER: 'mock',
      DATABASE_URL: 'postgres://payment:payment@localhost:5432/cinema_test',
      API_SERVICE_PUBLIC_KEY: TEST_API_SERVICE_PUBLIC_KEY,
    }),
    SERVICE_NAME,
  );
  const service = new ReconciliationsService(new ReconciliationsRepository(db), logger);
  const event = await seed(200000);
  const id = await open(event.id, 'partial_amount');
  const adminA = randomUUID();
  const adminB = randomUUID();

  const results = await Promise.allSettled([
    service.close(id, {
      status: 'resolved',
      resolution: 'refunded',
      note: 'Transferred 200,000 VND back, ref FT1',
      resolvedBy: adminA,
    }),
    service.close(id, {
      status: 'dismissed',
      resolution: 'no_action',
      note: 'Attempted concurrent close',
      resolvedBy: adminB,
    }),
  ]);

  const fulfilled = results.filter((item) => item.status === 'fulfilled');
  const rejected = results.filter((item) => item.status === 'rejected');
  expect(fulfilled).toHaveLength(1);
  expect(rejected).toHaveLength(1);
  expect(rejected[0]?.reason).toBeInstanceOf(ReconciliationAlreadyClosedException);

  const winner = fulfilled[0]!.value;
  const persisted = await service.getById(id);
  expect(persisted).toEqual(winner);
  expect([adminA, adminB]).toContain(persisted.resolvedBy);
});

it('accepts the same decision again but rejects another admin or another decision', async () => {
  const logger = createLogger(
    loadEnv({
      NODE_ENV: 'test',
      PAYMENT_PROVIDER: 'mock',
      DATABASE_URL: 'postgres://payment:payment@localhost:5432/cinema_test',
      API_SERVICE_PUBLIC_KEY: TEST_API_SERVICE_PUBLIC_KEY,
    }),
    SERVICE_NAME,
  );
  const service = new ReconciliationsService(new ReconciliationsRepository(db), logger);
  const event = await seed(200000);
  const id = await open(event.id, 'partial_amount');
  const decision = {
    status: 'resolved',
    resolution: 'refunded',
    note: 'Transferred back, ref FT1',
    resolvedBy: randomUUID(),
  } as const;

  const [closed, doubleClick] = await Promise.all([
    service.close(id, decision),
    service.close(id, decision),
  ]);
  expect(doubleClick).toEqual(closed);
  expect(await service.close(id, decision)).toEqual(closed);

  for (const change of [
    { resolvedBy: randomUUID() },
    { note: 'Another note' },
    { resolution: 'no_action' as const },
    { status: 'dismissed' as const },
  ])
    await expect(service.close(id, { ...decision, ...change })).rejects.toBeInstanceOf(
      ReconciliationAlreadyClosedException,
    );
  expect(await service.getById(id)).toEqual(closed);
});

it('reads and closes an unlinked case and throws not found for unknown ids', async () => {
  const logger = createLogger(
    loadEnv({
      NODE_ENV: 'test',
      PAYMENT_PROVIDER: 'mock',
      DATABASE_URL: 'postgres://payment:payment@localhost:5432/cinema_test',
      API_SERVICE_PUBLIC_KEY: TEST_API_SERVICE_PUBLIC_KEY,
    }),
    SERVICE_NAME,
  );
  const service = new ReconciliationsService(new ReconciliationsRepository(db), logger);
  const event = await seed(150000, false);
  const id = await open(event.id, 'payment_not_found');
  const adminId = randomUUID();

  const pending = await service.getById(id);
  expect(pending).toMatchObject({
    id,
    orderId: null,
    paymentId: null,
    expectedAmount: null,
    receivedAmount: 150000,
    status: 'pending',
  });

  const closed = await service.close(id, {
    status: 'resolved',
    resolution: 'customer_contacted',
    note: 'Verified bank statement with payer',
    resolvedBy: adminId,
  });
  expect(closed).toMatchObject({
    id,
    orderId: null,
    paymentId: null,
    status: 'resolved',
    resolution: 'customer_contacted',
    note: 'Verified bank statement with payer',
    resolvedBy: adminId,
  });
  expect(closed.resolvedAt).not.toBeNull();

  await expect(service.getById(randomUUID())).rejects.toBeInstanceOf(
    ReconciliationNotFoundException,
  );
  await expect(
    service.close(randomUUID(), {
      status: 'dismissed',
      resolution: 'no_action',
      note: 'Missing case',
      resolvedBy: adminId,
    }),
  ).rejects.toBeInstanceOf(ReconciliationNotFoundException);
});
