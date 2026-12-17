import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import * as migration from '@/db/migrations/20261217000100_add_showtime_delete_audit';
import { useTestDb } from '@test/support/database';
import { makeUserRow } from '@test/support/factories/users';

const { db } = useTestDb();

it('accepts showtime.delete and refuses to downgrade while such rows exist', async () => {
  const admin = makeUserRow();
  await db('users').insert({ ...admin, role: 'admin' });
  const row = (action: string, targetType = 'showtime') => ({
    actor_id: admin.id,
    action,
    target_type: targetType,
    target_id: randomUUID(),
  });

  await db('audit_logs').insert(row('showtime.delete'));
  await expect(db('audit_logs').insert(row('showtime.delete', 'movie'))).rejects.toMatchObject({
    code: '23514',
  });
  await expect(db.transaction(migration.down)).rejects.toThrow(/showtime\.delete audit history/);

  await db('audit_logs').where({ action: 'showtime.delete' }).delete();
  await db.transaction(migration.down);
  await expect(db('audit_logs').insert(row('showtime.delete'))).rejects.toMatchObject({
    code: '23514',
  });
  // Earlier actions stay valid in both directions.
  await db('audit_logs').insert([row('showtime.cancel'), row('user.cinema_change', 'user')]);
  await db.transaction(migration.up);
  await db('audit_logs').insert(row('showtime.delete'));
});
