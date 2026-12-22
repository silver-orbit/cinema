import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw(`
    ALTER TABLE provider_events
      ADD CONSTRAINT provider_events_case_payment_key UNIQUE (id, payment_id),
      ADD CONSTRAINT provider_events_case_order_key UNIQUE (id, order_id);

    CREATE TABLE reconciliations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      event_id varchar(100) NOT NULL UNIQUE REFERENCES provider_events(id) ON DELETE RESTRICT,
      payment_id uuid,
      order_id uuid,
      reason text NOT NULL CHECK (btrim(reason) <> ''),
      expected_amount integer CHECK (expected_amount > 0),
      received_amount integer CHECK (received_amount >= 0),
      status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'dismissed')),
      resolution text CHECK (btrim(resolution) <> ''),
      note text,
      resolved_by uuid,
      resolved_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      CHECK (payment_id IS NULL OR order_id IS NOT NULL),
      -- Each known ID must match its event even when the other ID is null.
      FOREIGN KEY (event_id, payment_id) REFERENCES provider_events(id, payment_id) ON DELETE RESTRICT,
      FOREIGN KEY (event_id, order_id) REFERENCES provider_events(id, order_id) ON DELETE RESTRICT,
      CHECK (
        (status = 'pending' AND num_nonnulls(resolution, resolved_by, resolved_at) = 0)
        OR (status IN ('resolved', 'dismissed')
          AND num_nonnulls(resolution, resolved_by, resolved_at) = 3 AND resolved_at >= created_at)
      )
    );
    CREATE INDEX reconciliations_status_idx ON reconciliations (status, created_at DESC, id DESC);
    CREATE INDEX reconciliations_payment_idx ON reconciliations (payment_id) WHERE payment_id IS NOT NULL;
    CREATE INDEX reconciliations_order_idx ON reconciliations (order_id) WHERE order_id IS NOT NULL;
  `);
}

export async function down(db: Knex) {
  await db.raw('LOCK TABLE reconciliations IN ACCESS EXCLUSIVE MODE');
  if (await db('reconciliations').first('id')) {
    throw new Error('Cannot downgrade while reconciliation history exists');
  }
  await db.raw(`
    DROP TABLE reconciliations;
    ALTER TABLE provider_events
      DROP CONSTRAINT provider_events_case_order_key,
      DROP CONSTRAINT provider_events_case_payment_key;
  `);
}
