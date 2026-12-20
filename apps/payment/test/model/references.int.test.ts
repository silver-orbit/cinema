import { randomUUID } from 'node:crypto';
import { it, expect } from 'vitest';
import * as migration from '@/db/migrations/20261221000000_scope_payment_references';
import { useTestDb } from '../support/database';

const { db } = useTestDb();
function row(provider: string, code: string | null, ref: string | null) {
  return {
    provider,
    order_id: randomUUID(),
    amount: 100,
    provider_order_code: code,
    provider_ref: ref,
    expires_at: new Date(),
  };
}
it('round trips existing numeric references and null legacy rows', async () => {
  await db.transaction(async (trx) => {
    await migration.down(trx);
    await trx('payments').insert([
      row('payos', '1234567890123', 'legacy'),
      row('payos', null, null),
    ]);
    await migration.up(trx);
    expect(await trx('payments').pluck('provider_order_code')).toEqual(
      expect.arrayContaining(['1234567890123', null]),
    );
    await migration.down(trx);
    await migration.up(trx);
  });
});

it('scopes both references by provider but keeps active order uniqueness global', async () => {
  const existing = row('payos', '123', 'link');
  await db('payments').insert([existing, row('mock', '123', 'link')]);
  await expect(db('payments').insert(row('mock', '123', 'different'))).rejects.toMatchObject({
    constraint: 'payments_provider_order_code_unique',
  });
  await expect(db('payments').insert(row('mock', 'different', 'link'))).rejects.toMatchObject({
    constraint: 'payments_provider_ref_unique',
  });
  await expect(
    db('payments').insert({ ...row('mock', 'other', 'other'), order_id: existing.order_id }),
  ).rejects.toMatchObject({ constraint: 'payments_active_order_id_idx' });
  await expect(db.transaction(migration.down)).rejects.toThrow('incompatible');
  expect(await db('payments')).toHaveLength(2);
});

it.each([
  ['mock-1', 'id'],
  ['9223372036854775808', 'id'],
  ['123', 'x'.repeat(101)],
  ['0123', 'id'],
])('refuses a lossy downgrade of %s', async (code, ref) => {
  await db('payments').insert(row('mock', code, ref));
  await expect(db.transaction(migration.down)).rejects.toThrow('incompatible');
  expect(await db('payments').first()).toMatchObject({
    provider_order_code: code,
    provider_ref: ref,
  });
});
