import type { Knex } from 'knex';

export async function up(knex: Knex) {
  await knex.raw(`
    DO $$
    DECLARE trgm_schema name;
    BEGIN
      IF EXISTS (SELECT FROM movies WHERE slug = 'suggestions') THEN
        RAISE EXCEPTION 'Rename the reserved movie slug "suggestions" before migrating';
      END IF;
      IF NOT EXISTS (SELECT FROM pg_extension WHERE extname = 'pg_trgm') THEN
        PERFORM pg_advisory_xact_lock(hashtext('cinema.pg_trgm'));
        CREATE SCHEMA IF NOT EXISTS extensions;
        CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
      END IF;

      -- API connections only have the application schema on their search path.
      SELECT n.nspname INTO STRICT trgm_schema
      FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
      WHERE e.extname = 'pg_trgm';
      EXECUTE format('CREATE INDEX movies_title_trgm_idx ON movies USING gin (title %I.gin_trgm_ops)', trgm_schema);
      EXECUTE format('CREATE INDEX movies_original_title_trgm_idx ON movies USING gin (original_title %I.gin_trgm_ops)', trgm_schema);
    END $$;
  `);
}

export async function down(knex: Knex) {
  // The extension may be shared by other schemas.
  await knex.raw('DROP INDEX movies_original_title_trgm_idx, movies_title_trgm_idx');
}
