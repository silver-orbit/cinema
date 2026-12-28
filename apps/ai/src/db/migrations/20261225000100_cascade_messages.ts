import type { Knex } from 'knex';

const COLUMN = 'conversation_id';

export async function up(knex: Knex) {
  await knex.schema.alterTable('messages', (table) => {
    table.dropForeign(COLUMN);
    table.foreign(COLUMN).references('conversations.id').onDelete('CASCADE');
  });
}

export async function down(knex: Knex) {
  await knex.schema.alterTable('messages', (table) => {
    table.dropForeign(COLUMN);
    table.foreign(COLUMN).references('conversations.id');
  });
}
