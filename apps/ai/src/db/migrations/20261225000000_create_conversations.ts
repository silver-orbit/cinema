import type { Knex } from 'knex';

export async function up(knex: Knex) {
  await knex.schema.createTable('conversations', (table) => {
    table.uuid('id').primary().defaultTo(knex.fn.uuid());
    // A user of the api service, so there is no foreign key.
    table.uuid('user_id').notNullable();
    table.text('title').notNullable();
    table.timestamps(true, true);
    table.index(['user_id', 'updated_at']);
  });

  await knex.schema.createTable('messages', (table) => {
    table.uuid('id').primary().defaultTo(knex.fn.uuid());
    table.uuid('conversation_id').notNullable().references('conversations.id');
    table.text('role').notNullable().checkIn(['user', 'assistant'], 'messages_role_check');
    table.jsonb('parts').notNullable();
    table
      .text('status')
      .notNullable()
      .checkIn(['completed', 'stopped', 'failed'], 'messages_status_check');
    table.text('model');
    table.integer('input_tokens');
    table.integer('output_tokens');
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.index(['conversation_id', 'created_at']);
  });
}

export async function down(knex: Knex) {
  await knex.schema.dropTable('messages');
  await knex.schema.dropTable('conversations');
}
