import type { Knex } from 'knex';

export async function up(knex: Knex) {
  await knex.schema.alterTable('payments', (table) => {
    table.jsonb('qr').nullable();
  });
}

export async function down(knex: Knex) {
  await knex.schema.alterTable('payments', (table) => {
    table.dropColumn('qr');
  });
}
