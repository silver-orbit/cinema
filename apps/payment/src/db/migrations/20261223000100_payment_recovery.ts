import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw(`
    ALTER TABLE payments ADD COLUMN lookup_attempts integer NOT NULL DEFAULT 0,
      ADD COLUMN next_lookup_at timestamptz;
    UPDATE payments SET next_lookup_at=now()
      WHERE provider='payos' AND status IN ('pending','succeeded') AND expires_at > now()-interval '1 day';
    CREATE INDEX payments_lookup_due ON payments(next_lookup_at,id) WHERE next_lookup_at IS NOT NULL;
  `);
}
export async function down(db: Knex) {
  await db.raw('ALTER TABLE payments DROP COLUMN lookup_attempts, DROP COLUMN next_lookup_at');
}
