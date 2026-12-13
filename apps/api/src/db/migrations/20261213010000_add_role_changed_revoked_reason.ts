import type { Knex } from 'knex';

// Value lists are written out, not imported: a migration must not change with the app code.

/** Sessions revoked when an admin changes the user's role. */
export async function up(knex: Knex) {
  await knex.raw(`
    ALTER TABLE auth_sessions DROP CONSTRAINT auth_sessions_revoked_reason_check;
    ALTER TABLE auth_sessions ADD CONSTRAINT auth_sessions_revoked_reason_check
      CHECK (revoked_reason IN (
        'logout', 'logout_all', 'session_deleted', 'session_limit', 'replay',
        'password_changed', 'password_reset', 'account_banned', 'google_linked', 'role_changed'));
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`
    ALTER TABLE auth_sessions DROP CONSTRAINT auth_sessions_revoked_reason_check;
    UPDATE auth_sessions SET revoked_reason = 'logout_all' WHERE revoked_reason = 'role_changed';
    ALTER TABLE auth_sessions ADD CONSTRAINT auth_sessions_revoked_reason_check
      CHECK (revoked_reason IN (
        'logout', 'logout_all', 'session_deleted', 'session_limit', 'replay',
        'password_changed', 'password_reset', 'account_banned', 'google_linked'));
  `);
}
