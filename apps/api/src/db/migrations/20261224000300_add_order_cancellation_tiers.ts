import type { Knex } from 'knex';

const TIERS = '[{"hours":24,"percent":80}]';

// The default only fills existing orders. A new order must state the terms its customer was shown.
export async function up(db: Knex) {
  await db.raw(`
    ALTER TABLE orders
      ADD COLUMN cancellation_tiers jsonb NOT NULL DEFAULT '${TIERS}'
        CHECK (jsonb_typeof(cancellation_tiers) = 'array');
    ALTER TABLE orders ALTER COLUMN cancellation_tiers DROP DEFAULT;
  `);
}

export async function down(db: Knex) {
  await db.raw('LOCK TABLE orders IN ACCESS EXCLUSIVE MODE');
  if (await db('orders').whereRaw('cancellation_tiers <> ?::jsonb', [TIERS]).first('id'))
    throw new Error('Cannot downgrade without losing the refund terms saved on orders');
  await db.raw('ALTER TABLE orders DROP COLUMN cancellation_tiers');
}
