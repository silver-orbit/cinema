import type { Knex } from 'knex';

export async function up(knex: Knex) {
  await knex.schema.alterTable('provider_events', (table) => {
    table.string('provider_event_id', 200);
    table.string('fingerprint', 64);
    table.string('event_state', 20);
    table.string('provider_order_code', 100);
    table.string('provider_ref', 100);
    table.string('transaction_ref', 100);
    table.integer('amount');
    table.string('currency', 10);
    table.timestamp('occurred_at', { useTz: true });
    table.uuid('payment_id').references('id').inTable('payments').onDelete('SET NULL');
    table.uuid('order_id');
    table.string('reconciliation_status', 32);
    table.string('reconciliation_reason', 64);
    table.string('next_payment_status', 20);
    table.string('relay_status', 20).notNullable().defaultTo('not_required');
    table.timestamp('relayed_at', { useTz: true });
    table.integer('conflict_count').notNullable().defaultTo(0);
    table.timestamp('last_conflict_at', { useTz: true });
    table.string('last_conflict_fingerprint', 64);
    table.jsonb('last_conflict_payload');
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });

  await knex.raw(`
    UPDATE provider_events
    SET
      provider_event_id = COALESCE(provider_event_id, id),
      fingerprint = COALESCE(fingerprint, md5(payload::text) || md5(provider || ':' || id)),
      event_state = COALESCE(event_state, 'unknown'),
      reconciliation_status = COALESCE(reconciliation_status, 'needs_reconciliation')
  `);

  await knex.raw(`
    ALTER TABLE provider_events
      ALTER COLUMN id SET DEFAULT (gen_random_uuid()::text),
      ALTER COLUMN provider_event_id SET NOT NULL,
      ALTER COLUMN fingerprint SET NOT NULL,
      ALTER COLUMN event_state SET NOT NULL,
      ALTER COLUMN reconciliation_status SET NOT NULL
  `);

  await knex.raw(`
    ALTER TABLE provider_events
      ADD CONSTRAINT provider_events_event_state_check
        CHECK (event_state IN ('pending', 'paid', 'in_progress', 'failed', 'expired', 'unknown')),
      ADD CONSTRAINT provider_events_reconciliation_status_check
        CHECK (reconciliation_status IN ('verified', 'missing_data', 'partial_payment', 'needs_reconciliation', 'ignored_stale')),
      ADD CONSTRAINT provider_events_relay_status_check
        CHECK (relay_status IN ('not_required', 'pending', 'relayed', 'failed')),
      ADD CONSTRAINT provider_events_next_payment_status_check
        CHECK (next_payment_status IS NULL OR next_payment_status IN ('pending', 'succeeded', 'failed', 'expired')),
      ADD CONSTRAINT provider_events_conflict_count_check
        CHECK (conflict_count >= 0),
      ADD CONSTRAINT provider_events_provider_event_key_unique
        UNIQUE (provider, provider_event_id)
  `);

  await knex.raw(`
    CREATE INDEX provider_events_payment_id_idx
    ON provider_events (payment_id, received_at DESC, id DESC)
  `);

  await knex.raw(`
    CREATE INDEX provider_events_provider_order_code_idx
    ON provider_events (provider, provider_order_code)
  `);

  await knex.raw(`
    CREATE INDEX provider_events_reconciliation_status_idx
    ON provider_events (reconciliation_status, received_at DESC, id DESC)
  `);

  await knex.raw(`
    CREATE INDEX provider_events_pending_relay_idx
    ON provider_events (received_at ASC, id ASC)
    WHERE relay_status = 'pending'
  `);
}

export async function down(knex: Knex) {
  await knex.raw('DROP INDEX IF EXISTS provider_events_pending_relay_idx');
  await knex.raw('DROP INDEX IF EXISTS provider_events_reconciliation_status_idx');
  await knex.raw('DROP INDEX IF EXISTS provider_events_provider_order_code_idx');
  await knex.raw('DROP INDEX IF EXISTS provider_events_payment_id_idx');

  await knex.raw(`
    ALTER TABLE provider_events
      DROP CONSTRAINT IF EXISTS provider_events_provider_event_key_unique,
      DROP CONSTRAINT IF EXISTS provider_events_conflict_count_check,
      DROP CONSTRAINT IF EXISTS provider_events_next_payment_status_check,
      DROP CONSTRAINT IF EXISTS provider_events_relay_status_check,
      DROP CONSTRAINT IF EXISTS provider_events_reconciliation_status_check,
      DROP CONSTRAINT IF EXISTS provider_events_event_state_check,
      ALTER COLUMN id DROP DEFAULT
  `);

  await knex.schema.alterTable('provider_events', (table) => {
    table.dropColumn('updated_at');
    table.dropColumn('last_conflict_payload');
    table.dropColumn('last_conflict_fingerprint');
    table.dropColumn('last_conflict_at');
    table.dropColumn('conflict_count');
    table.dropColumn('relayed_at');
    table.dropColumn('relay_status');
    table.dropColumn('next_payment_status');
    table.dropColumn('reconciliation_reason');
    table.dropColumn('reconciliation_status');
    table.dropColumn('order_id');
    table.dropColumn('payment_id');
    table.dropColumn('occurred_at');
    table.dropColumn('currency');
    table.dropColumn('amount');
    table.dropColumn('transaction_ref');
    table.dropColumn('provider_ref');
    table.dropColumn('provider_order_code');
    table.dropColumn('event_state');
    table.dropColumn('fingerprint');
    table.dropColumn('provider_event_id');
  });
}
