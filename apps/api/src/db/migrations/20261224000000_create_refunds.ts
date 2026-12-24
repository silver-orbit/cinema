import type { Knex } from 'knex';

export async function up(db: Knex) {
  // Every pending migration shares one transaction. Take all locks first, in the order the payment
  // callback uses them, so live traffic waits instead of deadlocking with the deploy.
  await db.raw(
    'LOCK TABLE payment_events, orders, tickets, ticket_email_requests IN ACCESS EXCLUSIVE MODE',
  );
  await db.raw(`
    CREATE TABLE refunds (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id uuid NOT NULL REFERENCES orders ON DELETE RESTRICT,
      -- Copied from the order, so staff lists filter by cinema without reading the orders table.
      cinema_id uuid NOT NULL REFERENCES cinemas ON DELETE RESTRICT,
      source text NOT NULL CHECK (source IN ('cancellation','late_payment')),
      -- The receipt being returned. A cancellation returns the order, not one receipt.
      payment_event_id uuid UNIQUE REFERENCES payment_events ON DELETE RESTRICT,
      status text NOT NULL
        CHECK (status IN ('awaiting_account','requested','processing','succeeded','failed')),
      method text NOT NULL DEFAULT 'manual' CHECK (method IN ('manual','payos')),
      amount integer NOT NULL CHECK (amount > 0),
      percent smallint NOT NULL CHECK (percent BETWEEN 1 AND 100),
      bank_bin text CHECK (bank_bin ~ '^[0-9]{6}$'),
      account_number text CHECK (account_number ~ '^[A-Z0-9]{6,19}$'),
      account_name text CHECK (btrim(account_name) <> ''),
      account_issue text CHECK (btrim(account_issue) <> ''),
      transaction_ref text CHECK (btrim(transaction_ref) <> ''),
      note text,
      processed_by uuid REFERENCES users ON DELETE RESTRICT,
      completed_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      CONSTRAINT refunds_receipt_check
        CHECK ((source = 'late_payment') = (payment_event_id IS NOT NULL)),
      CONSTRAINT refunds_account_check CHECK (
        num_nonnulls(bank_bin, account_number, account_name) IN (0, 3)
        AND (status = 'awaiting_account' OR bank_bin IS NOT NULL)
        AND (account_issue IS NULL OR status = 'awaiting_account')
      ),
      CONSTRAINT refunds_completion_check CHECK (
        (status = 'succeeded') = (completed_at IS NOT NULL)
        AND (status <> 'succeeded' OR transaction_ref IS NOT NULL)
        AND (status <> 'succeeded' OR method <> 'manual' OR processed_by IS NOT NULL)
        AND (completed_at IS NULL OR completed_at >= created_at)
      )
    );
    CREATE UNIQUE INDEX refunds_cancellation_key ON refunds (order_id) WHERE source = 'cancellation';
    CREATE INDEX refunds_order_idx ON refunds (order_id, created_at DESC);
    CREATE INDEX refunds_queue_idx ON refunds (cinema_id, status, created_at, id);

    ALTER TABLE payment_events
      DROP CONSTRAINT payment_events_outcome_check,
      ADD CONSTRAINT payment_events_outcome_check
        CHECK (outcome IN ('applied','ignored','review','refund_pending')),
      ADD CONSTRAINT payment_events_refund_check CHECK (
        outcome <> 'refund_pending'
        OR (status = 'succeeded' AND reason IS NOT NULL AND btrim(reason) <> '')
      );

    ALTER TABLE ticket_email_requests
      ADD COLUMN refund_id uuid REFERENCES refunds ON DELETE RESTRICT,
      -- Refund facts at the time of the change; the row may move on before the mail is sent.
      ADD COLUMN data jsonb,
      DROP CONSTRAINT ticket_email_requests_kind_check,
      ADD CONSTRAINT ticket_email_requests_kind_check CHECK (
        kind IN ('initial','resend','refund-requested','refund-completed','refund-account-needed')
      ),
      ADD CONSTRAINT ticket_email_requests_refund_check CHECK (
        (kind LIKE 'refund-%') = (refund_id IS NOT NULL)
        AND (refund_id IS NOT NULL) = (data IS NOT NULL)
      );
  `);
}

export async function down(db: Knex) {
  await db.raw(
    'LOCK TABLE refunds, payment_events, ticket_email_requests IN ACCESS EXCLUSIVE MODE',
  );
  if (
    (await db('refunds').first('id')) ||
    (await db('payment_events').where({ outcome: 'refund_pending' }).first('event_id'))
  )
    throw new Error('Cannot downgrade while refunds exist');
  await db.raw(`
    ALTER TABLE ticket_email_requests
      DROP CONSTRAINT ticket_email_requests_refund_check,
      DROP CONSTRAINT ticket_email_requests_kind_check,
      ADD CONSTRAINT ticket_email_requests_kind_check CHECK (kind IN ('initial','resend')),
      DROP COLUMN data,
      DROP COLUMN refund_id;
    ALTER TABLE payment_events
      DROP CONSTRAINT payment_events_refund_check,
      DROP CONSTRAINT payment_events_outcome_check,
      ADD CONSTRAINT payment_events_outcome_check
        CHECK (outcome IN ('applied','ignored','review'));
    DROP TABLE refunds;
  `);
}
