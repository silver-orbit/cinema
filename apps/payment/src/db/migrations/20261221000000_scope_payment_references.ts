import type { Knex } from 'knex';

// Preserve constraint names for the existing collision handler during rolling deploys.
export async function up(db: Knex) {
  await db.raw(`
    ALTER TABLE payments
      DROP CONSTRAINT payments_provider_order_code_unique,
      DROP CONSTRAINT payments_provider_ref_unique,
      ALTER COLUMN provider_order_code TYPE varchar(255) USING provider_order_code::text,
      ALTER COLUMN provider_ref TYPE varchar(255);
    ALTER TABLE payments
      ADD CONSTRAINT payments_provider_order_code_unique UNIQUE (provider, provider_order_code),
      ADD CONSTRAINT payments_provider_ref_unique UNIQUE (provider, provider_ref);
  `);
}

export async function down(db: Knex) {
  // Never truncate identifiers or merge references from different providers.
  await db.raw(`
    LOCK TABLE payments IN ACCESS EXCLUSIVE MODE;
    DO $$ BEGIN
      IF EXISTS (
        SELECT 1 FROM payments WHERE length(provider_ref) > 100 OR
        CASE WHEN provider_order_code ~ '^(0|-{0,1}[1-9][0-9]*)$'
          THEN provider_order_code::numeric NOT BETWEEN -9223372036854775808 AND 9223372036854775807
          ELSE provider_order_code IS NOT NULL
        END
      )
      OR EXISTS (SELECT 1 FROM payments WHERE provider_order_code IS NOT NULL GROUP BY provider_order_code HAVING count(*) > 1)
      OR EXISTS (SELECT 1 FROM payments WHERE provider_ref IS NOT NULL GROUP BY provider_ref HAVING count(*) > 1)
      THEN
        RAISE EXCEPTION 'Payment references are incompatible with legacy bigint or global uniqueness';
      END IF;
    END $$;
    ALTER TABLE payments
      DROP CONSTRAINT payments_provider_order_code_unique,
      DROP CONSTRAINT payments_provider_ref_unique,
      ALTER COLUMN provider_order_code TYPE bigint USING provider_order_code::bigint,
      ALTER COLUMN provider_ref TYPE varchar(100);
    ALTER TABLE payments
      ADD CONSTRAINT payments_provider_order_code_unique UNIQUE(provider_order_code),
      ADD CONSTRAINT payments_provider_ref_unique UNIQUE(provider_ref);
  `);
}
