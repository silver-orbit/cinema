import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw(`
    ALTER TABLE orders ADD COLUMN cinema_id uuid REFERENCES cinemas ON DELETE RESTRICT;
    UPDATE orders o SET cinema_id = s.cinema_id FROM showtimes s WHERE s.id = o.showtime_id;
    ALTER TABLE orders ALTER COLUMN cinema_id SET NOT NULL;
    CREATE INDEX orders_cinema_history_idx ON orders (cinema_id, created_at DESC, id DESC);
  `);
}

export async function down(db: Knex) {
  await db.raw(`
    DROP INDEX orders_cinema_history_idx;
    ALTER TABLE orders DROP COLUMN cinema_id;
  `);
}
