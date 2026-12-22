import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import * as migration from '@/db/migrations/20261221232000_expand_provider_events';
import * as cases from '@/db/migrations/20261222000200_create_reconciliations';
import { useTestDb } from '../support/database';

const { db } = useTestDb();
const legacy = { id: 'old-event', provider: 'payos', payload: { historical: true } };
it('preserves legacy events without relaying or assuming a verified fingerprint', async () => {
  await db.transaction(cases.down);
  await db.transaction(migration.down);
  await db('provider_events').insert(legacy);
  await db.transaction(migration.up);
  expect(await db('provider_events').first()).toMatchObject({
    ...legacy,
    provider_event_id: legacy.id,
    relay_status: 'not_required',
    fingerprint: null,
  });
  await expect(db.transaction(migration.down)).rejects.toThrow('Cannot downgrade');
  await db.transaction(cases.up);
});
it('deduplicates within a provider and supports full-length references', async () => {
  const row = {
    provider: 'mock',
    provider_event_id: 'one',
    provider_ref: 'a'.repeat(255),
    payload: {},
  };
  await db('provider_events').insert([row, { ...row, provider: 'payos' }]);
  await expect(db('provider_events').insert(row)).rejects.toMatchObject({ code: '23505' });
  expect(await db('provider_events')).toHaveLength(2);
});
it('queues complete verified outcomes only and preserves the ACK', async () => {
  const order_id = randomUUID();
  const payment_id = randomUUID();
  await db('payments').insert({
    id: payment_id,
    order_id,
    amount: 230000,
    provider: 'mock',
    expires_at: new Date(),
  });
  const row = {
    provider: 'mock',
    provider_event_id: 'tx',
    payload: {},
    fingerprint: 'a'.repeat(64),
    payment_id,
    order_id,
    event_state: 'paid',
    next_payment_status: 'succeeded',
    amount: 230000,
    currency: 'VND',
    occurred_at: new Date(),
    reconciliation_status: 'verified',
    relay_status: 'pending',
  };
  for (const change of [
    { payment_id: null },
    { occurred_at: null },
    { currency: null },
    { event_state: 'unknown' },
    { reconciliation_status: 'partial_payment' },
    { amount: 0 },
    { next_payment_status: 'expired' },
  ]) {
    await expect(db('provider_events').insert({ ...row, ...change })).rejects.toMatchObject({
      code: '23514',
    });
  }
  const otherOrder = randomUUID();
  await db('payments').insert({
    order_id: otherOrder,
    amount: 230000,
    provider: 'mock',
    expires_at: new Date(),
  });
  for (const change of [{ order_id: otherOrder }, { provider: 'payos' }]) {
    await expect(db('provider_events').insert({ ...row, ...change })).rejects.toMatchObject({
      code: '23503',
    });
  }
  await db('provider_events').insert(row);
  await expect(db('provider_events').update({ relay_status: 'relayed' })).rejects.toMatchObject({
    code: '23514',
  });
  await db('provider_events').update({
    relay_status: 'relayed',
    relayed_at: new Date(),
    relay_outcome: 'review',
  });
  expect(await db('provider_events').first()).toMatchObject({
    relay_status: 'relayed',
    relay_outcome: 'review',
  });
});
