import type { Knex } from 'knex';

export async function up(db: Knex) {
  // PayOS truncates the provider deadline to whole seconds.
  await db.raw(`
    ALTER TABLE payments ADD COLUMN provider_expires_at timestamptz
      CONSTRAINT payments_provider_deadline_check CHECK (provider_expires_at BETWEEN
        CASE WHEN provider = 'payos' THEN date_trunc('second', expires_at) ELSE expires_at END
        AND expires_at + interval '1 minute')
  `);
}

export async function down(db: Knex) {
  await db.raw('LOCK TABLE payments IN ACCESS EXCLUSIVE MODE');
  if (await db('payments').whereNotNull('provider_expires_at').first())
    throw new Error('Cannot discard recorded provider deadlines');
  await db.schema.alterTable('payments', (table) => table.dropColumn('provider_expires_at'));
}
