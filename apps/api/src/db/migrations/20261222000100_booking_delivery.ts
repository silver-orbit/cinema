import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw(`
    CREATE INDEX orders_guest_history_idx
      ON orders (contact_email, created_at DESC, id DESC) WHERE guest_session_hash IS NOT NULL;

    CREATE TABLE tickets (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id uuid NOT NULL,
      seat_id uuid NOT NULL,
      ordinal smallint NOT NULL CHECK (ordinal BETWEEN 1 AND 4),
      ticket_code text NOT NULL UNIQUE CHECK (ticket_code ~ '^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{16}$'),
      issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      FOREIGN KEY (order_id, seat_id) REFERENCES order_seats (order_id, seat_id) ON DELETE RESTRICT,
      UNIQUE (order_id, seat_id, ordinal)
    );

    -- Keep unmatched notifications for reconciliation, including unknown order IDs.
    CREATE TABLE payment_events (
      event_id uuid PRIMARY KEY,
      payment_id uuid NOT NULL,
      order_id uuid NOT NULL,
      fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
      status text NOT NULL CHECK (status IN ('succeeded','failed','expired')),
      amount integer NOT NULL,
      currency text NOT NULL CHECK (currency = 'VND'),
      occurred_at timestamptz NOT NULL,
      received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      processed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      outcome text NOT NULL CHECK (outcome IN ('applied','ignored','review')),
      reason text,
      CHECK ((status = 'succeeded' AND amount BETWEEN 1 AND 2000000000)
          OR (status <> 'succeeded' AND amount = 0)),
      CHECK (outcome <> 'applied' OR status = 'succeeded'),
      CHECK (outcome <> 'review' OR (reason IS NOT NULL AND btrim(reason) <> ''))
    );
    CREATE UNIQUE INDEX payment_events_applied_order_key ON payment_events (order_id)
      WHERE outcome = 'applied';
    CREATE UNIQUE INDEX payment_events_applied_payment_key ON payment_events (payment_id)
      WHERE outcome = 'applied';
    CREATE INDEX payment_events_order_idx ON payment_events (order_id, received_at DESC);
    CREATE INDEX payment_events_payment_idx ON payment_events (payment_id, received_at DESC);
    CREATE INDEX payment_events_review_idx ON payment_events (received_at, event_id)
      WHERE outcome = 'review';

    CREATE TABLE ticket_email_requests (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id uuid NOT NULL REFERENCES orders ON DELETE RESTRICT,
      kind text NOT NULL CHECK (kind IN ('initial','resend')),
      idempotency_key uuid NOT NULL UNIQUE,
      status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','failed')),
      attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
      next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      lease_until timestamptz,
      notification_message_id uuid UNIQUE,
      accepted_at timestamptz,
      last_error text,
      created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      CHECK ((status = 'accepted') = (accepted_at IS NOT NULL)),
      CHECK ((status = 'accepted') = (notification_message_id IS NOT NULL)),
      CHECK (status = 'pending' OR lease_until IS NULL)
    );
    CREATE UNIQUE INDEX ticket_email_initial_key ON ticket_email_requests (order_id)
      WHERE kind = 'initial';
    CREATE INDEX ticket_email_order_idx ON ticket_email_requests (order_id, created_at DESC);
    CREATE INDEX ticket_email_due_idx ON ticket_email_requests (next_attempt_at, id)
      WHERE status = 'pending';
  `);
}

export async function down(db: Knex) {
  await db.raw(
    'LOCK TABLE tickets, payment_events, ticket_email_requests IN ACCESS EXCLUSIVE MODE',
  );
  for (const table of ['tickets', 'payment_events', 'ticket_email_requests']) {
    if (await db(table).first()) throw new Error(`Cannot downgrade while ${table} contains data`);
  }
  await db.raw(`
    DROP TABLE ticket_email_requests, payment_events, tickets;
    DROP INDEX orders_guest_history_idx;
  `);
}
