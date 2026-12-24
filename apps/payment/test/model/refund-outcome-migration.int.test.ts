import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import * as migration from '@/db/migrations/20261224000000_add_refund_pending_outcome';
import { RelayRepository } from '@/model/relay.repository';
import { useTestDb } from '../support/database';

const { db } = useTestDb();

async function pendingEvent() {
  const order_id = randomUUID();
  const payment_id = randomUUID();
  await db('payments').insert({
    id: payment_id,
    order_id,
    provider: 'mock',
    amount: 230_000,
    expires_at: new Date(),
  });
  await db('provider_events').insert({
    id: randomUUID(),
    provider: 'mock',
    provider_event_id: randomUUID(),
    fingerprint: 'a'.repeat(64),
    event_state: 'paid',
    order_id,
    payment_id,
    amount: 230_000,
    currency: 'VND',
    occurred_at: new Date(),
    reconciliation_status: 'verified',
    next_payment_status: 'succeeded',
    relay_status: 'pending',
    payload: {},
  });
}

it('stores a Core refund as relayed without a case, and keeps it on downgrade', async () => {
  await db.transaction(migration.down);
  await db.transaction(migration.up);
  await pendingEvent();
  const relay = new RelayRepository(db);
  const claim = (await relay.claim())!;
  const done = {
    status: 'relayed',
    outcome: 'refund_pending',
    reconciliationReason: null,
  } as const;
  expect(await relay.complete(claim, done)).toBe(true);
  expect(await db('provider_events').select('relay_status', 'relay_outcome')).toEqual([
    { relay_status: 'relayed', relay_outcome: 'refund_pending' },
  ]);
  expect(await db('reconciliations')).toHaveLength(0);
  await expect(db.transaction(migration.down)).rejects.toThrow('Cannot downgrade');
});
