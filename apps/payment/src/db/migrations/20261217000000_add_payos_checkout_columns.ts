import type { Knex } from 'knex';

export async function up(knex: Knex) {
  await knex.schema.alterTable('payments', (table) => {
    table.bigInteger('provider_order_code').unique();
    table.text('checkout_url');
  });

  await knex.raw(`
    CREATE UNIQUE INDEX payments_active_order_id_idx
    ON payments (order_id)
    WHERE status IN ('pending', 'succeeded')
  `);
}

export async function down(knex: Knex) {
  await knex.raw('DROP INDEX IF EXISTS payments_active_order_id_idx');

  await knex.schema.alterTable('payments', (table) => {
    table.dropColumn('checkout_url');
    table.dropColumn('provider_order_code');
  });
}
