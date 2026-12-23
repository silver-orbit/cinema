import { randomUUID } from 'node:crypto';
import { it, expect } from 'vitest';
import * as catalog from '@/db/migrations/20261218000000_rename_concessions';
import * as orders from '@/db/migrations/20261218000100_create_orders';
import * as refunds from '@/db/migrations/20261224000000_create_refunds';
import * as checkIn from '@/db/migrations/20261224000100_add_check_in_and_order_cinema';
import * as delivery from '@/db/migrations/20261222000100_booking_delivery';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { makeUserRow } from '@test/support/factories/users';

const { db } = useTestDb();

it('round-trips the old catalog, including cinema overrides and historical audit events', async () => {
  await db.transaction(checkIn.down);
  await db.transaction(refunds.down);
  await db.transaction(delivery.down);
  await db.transaction(orders.down);
  await db.transaction(catalog.down);
  const cinema = makeCinemaRow(),
    user = makeUserRow(),
    id = randomUUID();
  await db('cinemas').insert(cinema);
  await db('users').insert(user);
  await db('combos').insert({ id, code: 'DUO', name: 'Duo', price: 90000 });
  await db('cinema_combos').insert({ cinema_id: cinema.id, combo_id: id, price_override: 0 });
  await db('audit_logs').insert({
    actor_id: user.id,
    action: 'combo.create',
    target_type: 'combo',
    target_id: id,
  });
  await db.transaction(catalog.up);
  expect(await db('concessions').first()).toMatchObject({ id, type: 'combo', price: 90000 });
  expect(await db('cinema_concessions').first()).toMatchObject({
    concession_id: id,
    price_override: 0,
  });
  expect(await db('audit_logs').pluck('action')).toEqual(['combo.create']);
  await db('concessions').update({ type: 'food' });
  await expect(db.transaction(catalog.down)).rejects.toThrow('Cannot downgrade');
  await db.transaction(orders.up);
  await expect(db.transaction(orders.up)).rejects.toThrow('Order tables already exist');
  await db.transaction(orders.down);
  await db.transaction(orders.up);
  await db.transaction(delivery.up);
  await db.transaction(refunds.up);
  await db.transaction(checkIn.up);
});
