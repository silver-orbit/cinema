import type { Knex } from 'knex';

export async function up(knex: Knex) {
  await knex.schema.createTable('outbox_messages', (table) => {
    table.uuid('id').primary().defaultTo(knex.fn.uuid());
    table.string('type', 50).notNullable();
    table.string('recipient', 255).notNullable();
    table.jsonb('payload').notNullable();
    table.string('status', 20).notNullable().defaultTo('pending');
    table.integer('attempts').notNullable().defaultTo(0);
    table.text('last_error');
    table.timestamp('available_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('sent_at', { useTz: true });
    table.timestamps(true, true);
    table.index(['status', 'available_at']);
  });
}

export async function down(knex: Knex) {
  await knex.schema.dropTable('outbox_messages');
}
