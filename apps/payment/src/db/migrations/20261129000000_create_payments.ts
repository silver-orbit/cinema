import type { Knex } from 'knex';

export async function up(knex: Knex) {
  await knex.schema.createTable('payments', (table) => {
    table.uuid('id').primary().defaultTo(knex.fn.uuid());
    table.uuid('order_id').notNullable().index();
    table.integer('amount').notNullable();
    table.string('provider', 20).notNullable();
    table.string('provider_ref', 100).unique();
    table.string('status', 20).notNullable().defaultTo('pending');
    table.timestamp('expires_at', { useTz: true }).notNullable();
    table.timestamps(true, true);
  });

  await knex.schema.createTable('provider_events', (table) => {
    table.string('id', 100).primary();
    table.string('provider', 20).notNullable();
    table.jsonb('payload').notNullable();
    table.timestamp('received_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
}

export async function down(knex: Knex) {
  await knex.schema.dropTable('provider_events');
  await knex.schema.dropTable('payments');
}
