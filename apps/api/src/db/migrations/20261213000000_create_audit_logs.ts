import type { Knex } from 'knex';

// Value lists are written out, not imported: a migration must not change with the app code.

/** Append-only: the app never updates or deletes a row. */
export async function up(knex: Knex) {
  await knex.raw(`
    CREATE TABLE audit_logs (
      id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
      actor_id    uuid        NOT NULL REFERENCES users (id),
      action      text        NOT NULL CHECK (action IN (
                                'user.create', 'user.update', 'user.role_change',
                                'user.ban', 'user.unban', 'user.password_reset')),
      target_type text        NOT NULL CHECK (target_type IN ('user')),
      target_id   uuid        NOT NULL,
      changes     jsonb,
      reason      text,
      ip_address  text,
      request_id  text,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX audit_logs_target_idx ON audit_logs (target_type, target_id, created_at);
    CREATE INDEX audit_logs_actor_idx ON audit_logs (actor_id, created_at);
    CREATE INDEX audit_logs_created_at_idx ON audit_logs (created_at);
  `);
}

export async function down(knex: Knex) {
  await knex.raw('DROP TABLE audit_logs');
}
