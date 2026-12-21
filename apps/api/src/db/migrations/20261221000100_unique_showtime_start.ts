import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM showtimes WHERE status <> 'cancelled'
        GROUP BY cinema_id, movie_version_id, start_at HAVING count(*) > 1
      ) THEN
        RAISE EXCEPTION 'Duplicate screening starts found. Run the preflight query in docs/feature/movies.md before migrating.';
      END IF;
    END $$;
    CREATE UNIQUE INDEX showtimes_cinema_version_start_key
      ON showtimes (cinema_id, movie_version_id, start_at) WHERE status <> 'cancelled';
  `);
}

export async function down(db: Knex) {
  await db.raw('DROP INDEX showtimes_cinema_version_start_key');
}
