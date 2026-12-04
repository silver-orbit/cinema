import type { Knex } from 'knex';

export async function up(knex: Knex) {
  await knex.schema.createTable('users', (table) => {
    table.uuid('id').primary().defaultTo(knex.fn.uuid());
    table.string('email', 255).notNullable().unique();
    table.string('password_hash', 255).notNullable();
    table.string('full_name', 100).notNullable();
    table.string('phone', 20);
    table.string('role', 20).notNullable().defaultTo('customer');
    table.string('status', 20).notNullable().defaultTo('active');
    table.timestamp('email_verified_at', { useTz: true });
    table.timestamps(true, true);
    table.index(['role', 'status']);
  });
  await knex.raw(
    "ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('customer', 'staff', 'manager', 'admin'))",
  );
  await knex.raw(
    "ALTER TABLE users ADD CONSTRAINT users_status_check CHECK (status IN ('active', 'locked'))",
  );
}

export async function down(knex: Knex) {
  await knex.schema.dropTable('users');
}
