import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw(`
    ALTER TABLE payments ADD CONSTRAINT payments_event_owner_key UNIQUE (id, order_id, provider);
    ALTER TABLE provider_events
      ALTER COLUMN id SET DEFAULT gen_random_uuid()::text,
      ADD COLUMN provider_event_id text,
      ADD COLUMN fingerprint text CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
      ADD COLUMN event_state text NOT NULL DEFAULT 'unknown'
        CHECK (event_state IN ('pending','paid','in_progress','failed','expired','unknown')),
      ADD COLUMN provider_order_code varchar(255),
      ADD COLUMN provider_ref varchar(255),
      ADD COLUMN transaction_ref varchar(255),
      ADD COLUMN amount integer CHECK (amount >= 0),
      ADD COLUMN currency text,
      ADD COLUMN occurred_at timestamptz,
      ADD COLUMN payment_id uuid,
      ADD COLUMN order_id uuid,
      ADD COLUMN reconciliation_status text NOT NULL DEFAULT 'needs_reconciliation'
        CHECK (reconciliation_status IN ('verified','missing_data','partial_payment','needs_reconciliation','ignored_stale')),
      ADD COLUMN reconciliation_reason text,
      ADD COLUMN next_payment_status text CHECK (next_payment_status IN ('pending','succeeded','failed','expired')),
      ADD COLUMN conflict_count integer NOT NULL DEFAULT 0 CHECK (conflict_count >= 0),
      ADD COLUMN last_conflict_at timestamptz,
      ADD COLUMN last_conflict_fingerprint text,
      ADD COLUMN last_conflict_payload jsonb,
      ADD COLUMN relay_status text NOT NULL DEFAULT 'not_required'
        CHECK (relay_status IN ('not_required','pending','relayed','failed')),
      ADD COLUMN relay_attempts integer NOT NULL DEFAULT 0 CHECK (relay_attempts >= 0),
      ADD COLUMN next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      ADD COLUMN lease_until timestamptz,
      ADD COLUMN relayed_at timestamptz,
      ADD COLUMN relay_outcome text CHECK (relay_outcome IN ('applied','ignored','review')),
      ADD COLUMN last_error text,
      ADD COLUMN updated_at timestamptz NOT NULL DEFAULT clock_timestamp();

    -- Old IDs are opaque. Never claim to have verified their contents or queue them.
    UPDATE provider_events SET provider_event_id = id;
    ALTER TABLE provider_events
      ALTER COLUMN provider_event_id SET NOT NULL,
      ADD UNIQUE (provider, provider_event_id),
      ADD CHECK (payment_id IS NULL OR order_id IS NOT NULL),
      ADD FOREIGN KEY (payment_id, order_id, provider)
        REFERENCES payments (id, order_id, provider) ON DELETE RESTRICT,
      ADD CHECK (btrim(provider_event_id) <> ''),
      ADD CHECK (relay_status = 'not_required' OR (
        id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        AND reconciliation_status = 'verified' AND fingerprint IS NOT NULL
        AND payment_id IS NOT NULL AND order_id IS NOT NULL AND occurred_at IS NOT NULL
        AND currency IS NOT NULL AND currency = 'VND' AND amount IS NOT NULL
        AND next_payment_status IS NOT NULL
        AND ((next_payment_status = 'succeeded' AND event_state = 'paid' AND amount BETWEEN 1 AND 2000000000)
          OR (next_payment_status IN ('failed','expired') AND event_state = next_payment_status AND amount = 0))
      )),
      ADD CHECK ((relay_status = 'relayed') = (relayed_at IS NOT NULL)),
      ADD CHECK ((relay_status = 'relayed') = (relay_outcome IS NOT NULL)),
      ADD CHECK (relay_status = 'pending' OR lease_until IS NULL);

    CREATE INDEX provider_events_payment_id_idx ON provider_events (payment_id, received_at DESC, id DESC);
    CREATE INDEX provider_events_provider_order_code_idx ON provider_events (provider, provider_order_code);
    CREATE INDEX provider_events_reconciliation_status_idx
      ON provider_events (reconciliation_status, received_at DESC, id DESC);
    CREATE INDEX provider_events_pending_relay_idx ON provider_events (next_attempt_at, id)
      WHERE relay_status = 'pending';
  `);
}

export async function down(db: Knex) {
  await db.raw('LOCK TABLE provider_events IN ACCESS EXCLUSIVE MODE');
  if (await db('provider_events').first()) {
    throw new Error('Cannot downgrade while provider_events contains data');
  }
  await db.raw(`
    ALTER TABLE provider_events
      ALTER COLUMN id DROP DEFAULT,
      DROP COLUMN provider_event_id, DROP COLUMN fingerprint, DROP COLUMN event_state,
      DROP COLUMN provider_order_code, DROP COLUMN provider_ref, DROP COLUMN transaction_ref,
      DROP COLUMN amount, DROP COLUMN currency, DROP COLUMN occurred_at,
      DROP COLUMN payment_id, DROP COLUMN order_id, DROP COLUMN reconciliation_status,
      DROP COLUMN reconciliation_reason, DROP COLUMN next_payment_status,
      DROP COLUMN conflict_count, DROP COLUMN last_conflict_at,
      DROP COLUMN last_conflict_fingerprint, DROP COLUMN last_conflict_payload,
      DROP COLUMN relay_status, DROP COLUMN relay_attempts, DROP COLUMN next_attempt_at,
      DROP COLUMN lease_until, DROP COLUMN relayed_at, DROP COLUMN relay_outcome,
      DROP COLUMN last_error, DROP COLUMN updated_at;
    ALTER TABLE payments DROP CONSTRAINT payments_event_owner_key;
  `);
}
