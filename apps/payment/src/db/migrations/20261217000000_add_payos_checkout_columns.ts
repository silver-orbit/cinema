import type { Knex } from 'knex';

const ALLOWED_PAYMENT_STATUSES = ['pending', 'succeeded', 'failed', 'expired'] as const;

export async function up(knex: Knex) {
  const invalidRows = await knex('payments')
    .distinct<{ status: string | null }[]>('status')
    .whereNull('status')
    .orWhereNotIn('status', [...ALLOWED_PAYMENT_STATUSES]);

  if (invalidRows.length > 0) {
    const unexpected = invalidRows.map((row) => String(row.status)).join(', ');
    throw new Error(
      `Cannot apply payments_status_check: existing rows contain invalid status values (${unexpected})`,
    );
  }

  await knex.schema.alterTable('payments', (table) => {
    table.bigInteger('provider_order_code').unique();
    table.text('checkout_url');
  });

  await knex.raw(`
    ALTER TABLE payments
    ADD CONSTRAINT payments_status_check
    CHECK (status IN ('pending', 'succeeded', 'failed', 'expired'))
  `);

  await knex.raw(`
    CREATE UNIQUE INDEX payments_active_order_id_idx
    ON payments (order_id)
    WHERE status IN ('pending', 'succeeded')
  `);
}

export async function down(knex: Knex) {
  await knex.raw('DROP INDEX IF EXISTS payments_active_order_id_idx');
  await knex.raw('ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_status_check');

  await knex.schema.alterTable('payments', (table) => {
    table.dropColumn('checkout_url');
    table.dropColumn('provider_order_code');
  });
}
