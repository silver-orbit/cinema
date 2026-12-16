import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { makeUserRow } from '@test/support/factories/users';

const { db } = useTestDb();
const a = makeCinemaRow();
const admin = makeUserRow();

describe('cinema scope migration', () => {
  it('rolls back missing assignments and upgrades demo and explicitly mapped employees, including banned staff', async () => {
    const migration = await import('@/db/migrations/20261215000200_add_cinema_scope');
    await db('cinemas').insert(a);
    await db('users').insert({ ...admin, role: 'admin' });
    await db.transaction(migration.down);
    const demo = makeUserRow({ email: 'demo-manager@cinema.local' });
    const staff = makeUserRow();
    await db('users').insert([
      { ...demo, role: 'manager' },
      { ...staff, role: 'staff', status: 'banned' },
    ]);
    await expect(db.transaction(migration.up)).rejects.toThrow(
      /Missing cinema assignment \(staff=1\)/,
    );
    expect(await db('users').columnInfo()).not.toHaveProperty('cinema_id');
    expect(await db('cinemas').where({ slug: 'cinema-demo' })).toHaveLength(0);
    await db.raw(
      'CREATE TABLE employee_cinema_backfill (user_id uuid PRIMARY KEY, cinema_id uuid NOT NULL)',
    );
    await db('employee_cinema_backfill').insert({ user_id: staff.id, cinema_id: randomUUID() });
    await expect(db.transaction(migration.up)).rejects.toThrow(/Invalid or duplicate/);
    await db('employee_cinema_backfill').update({ cinema_id: a.id });
    await db.transaction(migration.up);
    await db.raw('DROP TABLE employee_cinema_backfill');
    expect(await db('users').where({ id: staff.id }).first()).toMatchObject({
      cinema_id: a.id,
      status: 'banned',
    });
    const [demoId] = await db('cinemas').where({ slug: 'cinema-demo' }).pluck<string[]>('id');
    expect(await db('users').where({ id: demo.id }).pluck('cinema_id')).toEqual([demoId]);
    await expect(
      db('users').where({ id: staff.id }).update({ cinema_id: null }),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      db('users').where({ id: admin.id }).update({ cinema_id: a.id }),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(db('cinemas').where({ id: a.id }).delete()).rejects.toMatchObject({
      code: '23503',
    });
  });
});
