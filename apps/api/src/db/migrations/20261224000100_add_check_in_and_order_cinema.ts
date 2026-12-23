import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw(`
    -- Nullable: during a rolling deploy the previous release still inserts orders without it.
    ALTER TABLE orders ADD COLUMN cinema_id uuid REFERENCES cinemas ON DELETE RESTRICT;
    UPDATE orders o SET cinema_id = s.cinema_id FROM showtimes s WHERE s.id = o.showtime_id;
    CREATE INDEX orders_cinema_history_idx ON orders (cinema_id, created_at DESC, id DESC);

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
    DROP INDEX orders_cinema_history_idx;
    ALTER TABLE orders DROP COLUMN cinema_id;
    ALTER TABLE tickets
      DROP CONSTRAINT tickets_check_in_check,
      DROP COLUMN checked_in_by,
      DROP COLUMN checked_in_at;
  `);
}
