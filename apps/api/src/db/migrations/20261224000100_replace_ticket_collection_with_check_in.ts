import type { Knex } from 'knex';

// Tickets are scanned one by one at the door, so orders no longer record a hand-over at the counter.
export async function up(db: Knex) {
  await db.raw(`
    ALTER TABLE orders
      DROP CONSTRAINT orders_collection_check,
      DROP COLUMN tickets_collected_at,
      DROP COLUMN tickets_collected_by,
      ADD CONSTRAINT orders_collection_check CHECK (
        (concessions_collected_at IS NULL) = (concessions_collected_by IS NULL)
        AND (concessions_collected_at IS NULL OR (status='paid' AND concessions_collected_at >= paid_at))
      );

    ALTER TABLE tickets
      ADD COLUMN checked_in_at timestamptz,
      ADD COLUMN checked_in_by uuid REFERENCES users ON DELETE RESTRICT,
      ADD CONSTRAINT tickets_check_in_check CHECK (
        (checked_in_at IS NULL) = (checked_in_by IS NULL)
        AND (checked_in_at IS NULL OR checked_in_at >= issued_at)
      );
  `);
}

export async function down(db: Knex) {
  await db.raw('LOCK TABLE orders, tickets IN ACCESS EXCLUSIVE MODE');
  if (await db('tickets').whereNotNull('checked_in_at').first('id'))
    throw new Error('Cannot downgrade without losing check-in history');
  await db.raw(`
    ALTER TABLE tickets
      DROP CONSTRAINT tickets_check_in_check,
      DROP COLUMN checked_in_by,
      DROP COLUMN checked_in_at;

    ALTER TABLE orders
      DROP CONSTRAINT orders_collection_check,
      ADD COLUMN tickets_collected_at timestamptz,
      ADD COLUMN tickets_collected_by uuid REFERENCES users ON DELETE RESTRICT,
      ADD CONSTRAINT orders_collection_check CHECK (
        (tickets_collected_at IS NULL) = (tickets_collected_by IS NULL)
        AND (concessions_collected_at IS NULL) = (concessions_collected_by IS NULL)
        AND (tickets_collected_at IS NULL OR (status='paid' AND tickets_collected_at >= paid_at))
        AND (concessions_collected_at IS NULL OR (status='paid' AND concessions_collected_at >= paid_at))
      );
  `);
}
