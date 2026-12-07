import type { Knex } from 'knex';

// Value lists are written out, not imported: a migration must not change with the app code.

export async function up(knex: Knex) {
  await knex.raw(`
    UPDATE users SET email = lower(email);
    ALTER TABLE users ADD CONSTRAINT users_email_lower_check CHECK (email = lower(email));
    ALTER TABLE users ADD COLUMN date_of_birth date;
    ALTER TABLE users DROP CONSTRAINT users_status_check;
    UPDATE users SET status = 'banned' WHERE status = 'locked';
    ALTER TABLE users ADD CONSTRAINT users_status_check CHECK (status IN ('active', 'banned'));
  `);

  await knex.raw(`
    CREATE TABLE auth_identities (
      id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id      uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      provider     text        NOT NULL CHECK (provider IN ('password', 'google')),
      subject      text        NOT NULL,
      secret_hash  text,
      created_at   timestamptz NOT NULL DEFAULT now(),
      updated_at   timestamptz NOT NULL DEFAULT now(),
      last_used_at timestamptz,
      UNIQUE (provider, subject),
      UNIQUE (user_id, provider),
      CHECK ((provider = 'password') = (secret_hash IS NOT NULL)),
      CHECK (provider <> 'password' OR subject = user_id::text)
    );
  `);

  await knex.raw(`
    CREATE TABLE auth_sessions (
      id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id             uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      remember            boolean     NOT NULL,
      created_at          timestamptz NOT NULL DEFAULT now(),
      last_refreshed_at   timestamptz NOT NULL,
      idle_expires_at     timestamptz NOT NULL,
      absolute_expires_at timestamptz NOT NULL,
      revoked_at          timestamptz,
      revoked_reason      text        CHECK (revoked_reason IN (
                                        'logout', 'logout_all', 'session_deleted', 'session_limit',
                                        'replay', 'password_changed', 'password_reset',
                                        'account_banned')),
      user_agent          text,
      ip_address          text,
      CHECK ((revoked_at IS NULL) = (revoked_reason IS NULL)),
      CHECK (idle_expires_at <= absolute_expires_at)
    );
    CREATE INDEX auth_sessions_user_id_revoked_at_idx ON auth_sessions (user_id, revoked_at);
    CREATE INDEX auth_sessions_idle_expires_at_idx ON auth_sessions (idle_expires_at);
  `);

  await knex.raw(`
    CREATE TABLE auth_refresh_tokens (
      id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
      session_id   uuid        NOT NULL REFERENCES auth_sessions (id) ON DELETE CASCADE,
      token_digest text        NOT NULL UNIQUE,
      created_at   timestamptz NOT NULL DEFAULT now(),
      consumed_at  timestamptz
    );
    CREATE INDEX auth_refresh_tokens_session_id_idx ON auth_refresh_tokens (session_id);
    -- At most one unconsumed token per session, so the chain cannot fork.
    CREATE UNIQUE INDEX auth_refresh_tokens_one_active_idx ON auth_refresh_tokens (session_id)
      WHERE consumed_at IS NULL;
  `);

  await knex.raw(`
    INSERT INTO auth_identities (user_id, provider, subject, secret_hash)
    SELECT id, 'password', id::text, password_hash FROM users WHERE password_hash <> '';
    ALTER TABLE users DROP COLUMN password_hash;
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`
    ALTER TABLE users ADD COLUMN password_hash varchar(255) NOT NULL DEFAULT '';
    UPDATE users u SET password_hash = i.secret_hash
      FROM auth_identities i WHERE i.user_id = u.id AND i.provider = 'password';
    ALTER TABLE users ALTER COLUMN password_hash DROP DEFAULT;
    DROP TABLE auth_refresh_tokens;
    DROP TABLE auth_sessions;
    DROP TABLE auth_identities;
    ALTER TABLE users DROP CONSTRAINT users_status_check;
    UPDATE users SET status = 'locked' WHERE status = 'banned';
    ALTER TABLE users ADD CONSTRAINT users_status_check CHECK (status IN ('active', 'locked'));
    ALTER TABLE users DROP COLUMN date_of_birth;
    ALTER TABLE users DROP CONSTRAINT users_email_lower_check;
  `);
}
