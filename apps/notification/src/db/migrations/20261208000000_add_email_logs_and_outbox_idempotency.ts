import type { Knex } from 'knex';

// Value lists are written out, not imported: a migration must not change with the app code.

export async function up(knex: Knex) {
  await knex.raw(`
    ALTER TABLE outbox_messages ADD COLUMN idempotency_key text;
    UPDATE outbox_messages SET idempotency_key = id::text WHERE idempotency_key IS NULL;
    ALTER TABLE outbox_messages ALTER COLUMN idempotency_key SET NOT NULL;
    ALTER TABLE outbox_messages
      ADD CONSTRAINT outbox_messages_idempotency_key_unique UNIQUE (idempotency_key);
    ALTER TABLE outbox_messages
      ADD CONSTRAINT outbox_messages_status_check CHECK (status IN ('pending', 'sent', 'failed'));
    ALTER TABLE outbox_messages
      ADD CONSTRAINT outbox_messages_attempts_check CHECK (attempts >= 0);
  `);

  await knex.raw(`
    CREATE TABLE email_logs (
      id                  uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
      message_id          uuid         NOT NULL UNIQUE
                                       REFERENCES outbox_messages (id) ON DELETE CASCADE,
      template            varchar(50)  NOT NULL,
      to_email            varchar(255) NOT NULL,
      status              text         NOT NULL CHECK (status IN ('sent', 'failed')),
      provider_message_id text,
      error               text,
      created_at          timestamptz  NOT NULL DEFAULT now()
    );
  `);
}

export async function down(knex: Knex) {
  await knex.raw(`
    DROP TABLE email_logs;
    ALTER TABLE outbox_messages DROP CONSTRAINT outbox_messages_attempts_check;
    ALTER TABLE outbox_messages DROP CONSTRAINT outbox_messages_status_check;
    ALTER TABLE outbox_messages DROP CONSTRAINT outbox_messages_idempotency_key_unique;
    ALTER TABLE outbox_messages DROP COLUMN idempotency_key;
  `);
}
