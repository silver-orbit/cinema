import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw(`
    ALTER TABLE orders ADD COLUMN timing_policy text NOT NULL DEFAULT 'legacy'
      CHECK (timing_policy IN ('legacy', 'standard'))
  `);
}

export async function down(db: Knex) {
  await db.raw('LOCK TABLE orders IN ACCESS EXCLUSIVE MODE');
  if (
    await db('orders')
      .where({ timing_policy: 'standard' })
      .whereIn('status', ['pending', 'pending_payment'])
      .first()
  )
    throw new Error('Cannot downgrade while standard orders are open');
  await db.schema.alterTable('orders', (table) => table.dropColumn('timing_policy'));
}
