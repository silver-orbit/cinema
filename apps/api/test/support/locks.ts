import type { Db } from '@repo/backend/database';
import { onTestFinished } from 'vitest';

/** Rolled back when the test ends, so a failed test never leaves rows locked for the next one. */
export async function openTransaction(db: Db) {
  const trx = await db.transaction();
  onTestFinished(async () => {
    if (!trx.isCompleted()) await trx.rollback();
  });
  return trx;
}

/** Waits until this many statements on orders or tickets of this database are blocked by a lock. */
export async function waitForLocks(db: Db, count: number) {
  for (let i = 0; i < 100; i++) {
    const { rows } = await db.raw<{ rows: { n: string }[] }>(
      `SELECT count(*) AS n FROM pg_stat_activity
       WHERE wait_event_type = 'Lock' AND datname = current_database()
         AND (query ILIKE '%tickets%' OR query ILIKE '%orders%')
         AND pid <> pg_backend_pid()`,
    );
    if (Number(rows[0]!.n) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('No request reached the lock');
}
