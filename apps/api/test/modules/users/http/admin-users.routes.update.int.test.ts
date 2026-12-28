import { type User } from '@/modules/users';
import { UsersRepository } from '@/modules/users/model/users.repository';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, bearer, createTestApp } from '@test/support/helpers';
import type { Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { db } = useTestDb();
const cinema = makeCinemaRow();

type UserRow = { id: string; role: User['role']; email_verified_at: Date | null };
type SessionRow = { user_id: string; revoked_reason: string | null };
type LogRow = { actor_id: string; target_id: string; action: string; changes: unknown };

async function insertUser(role: User['role']) {
  const user = makeUserRow();
  await db('users').insert({
    ...user,
    cinema_id: role === 'staff' || role === 'manager' ? cinema.id : null,
    role,
  });
  return user;
}

describe('admin changes users', () => {
  const app = createTestApp({ db });
  let admin: { id: string };
  beforeEach(async () => {
    await db('cinemas').insert(cinema);
    admin = await insertUser('admin');
  });

  const patch = async (path: string, body: object, actorId = admin.id) =>
    request(app)
      .patch(`/api/v1/admin/users/${path}`)
      .set('authorization', await adminBearer(db, actorId))
      .send(body);
  const logs = () => db<LogRow>('audit_logs').select();

  it('PATCH /admin/users/:id changes the email, verifies it and writes the audit log', async () => {
    const user = await insertUser('staff');

    const res = await patch(user.id, { email: 'Le.Tan@Cinova.vn', phone: '0901234567' });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      email: 'le.tan@cinova.vn',
      emailVerified: true,
      phone: '0901234567',
      fullName: user.full_name,
    });
    expect(await logs()).toMatchObject([
      {
        actor_id: admin.id,
        target_id: user.id,
        action: 'user.update',
        changes: { email: [user.email, 'le.tan@cinova.vn'], phone: [null, '0901234567'] },
      },
    ]);
  });

  it('PATCH /admin/users/:id keeps an unverified email unverified when it does not change', async () => {
    const user = await insertUser('customer');

    const res = await patch(user.id, { email: user.email });

    expect(res.status).toBe(200);
    expect(res.body.data.emailVerified).toBe(false);
    expect(await logs()).toEqual([]);
  });

  it('locks the actor and target before updating a profile', async () => {
    const target = await insertUser('admin');
    const updateByAdmin = UsersRepository.prototype.updateByAdmin;
    const lockedIds: string[] = [];
    const update = vi.spyOn(UsersRepository.prototype, 'updateByAdmin');
    update.mockImplementationOnce(async function (
      this: UsersRepository<Knex.Transaction>,
      ...args
    ) {
      for (const id of [admin.id, target.id]) {
        try {
          await db('users').where({ id }).forUpdate().noWait().first('id');
        } catch (error) {
          if ((error as { code?: string }).code !== '55P03') throw error;
          lockedIds.push(id);
        }
      }
      return updateByAdmin.call(this, ...args);
    });

    try {
      expect((await patch(target.id, { phone: '0901234567' })).status).toBe(200);
      expect(lockedIds).toEqual([admin.id, target.id]);
    } finally {
      update.mockRestore();
    }
  });

  it('PATCH /admin/users/:id returns 409 for a taken email and 404 for an unknown user', async () => {
    const user = await insertUser('customer');
    const other = await insertUser('customer');

    const taken = await patch(user.id, { email: other.email });
    expect(taken.status).toBe(409);
    expect(taken.body.code).toBe('USER.EMAIL_TAKEN');
    expect((await patch(randomUUID(), { fullName: 'X' })).status).toBe(404);
  });

  it('PATCH /admin/users/:id/role revokes the sessions and writes the audit log', async () => {
    const user = await insertUser('customer');
    const later = new Date(Date.now() + 60_000);
    await db('auth_sessions').insert({
      user_id: user.id,
      remember: false,
      last_refreshed_at: new Date(),
      idle_expires_at: later,
      absolute_expires_at: later,
    });

    const res = await patch(`${user.id}/role`, { role: 'manager', cinemaId: cinema.id });

    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe('manager');
    const session = await db<SessionRow>('auth_sessions').where({ user_id: user.id }).first();
    expect(session?.revoked_reason).toBe('role_changed');
    expect(await logs()).toMatchObject([
      { action: 'user.role_change', changes: { role: ['customer', 'manager'] } },
    ]);
  });

  it('PATCH /admin/users/:id/role refuses your own role', async () => {
    const res = await patch(`${admin.id}/role`, { role: 'staff', cinemaId: cinema.id });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('USER.CANNOT_CHANGE_OWN_ROLE');
  });

  it('keeps one admin when two admins demote each other at the same time', async () => {
    const other = await insertUser('admin');

    const results = await Promise.all([
      patch(`${other.id}/role`, { role: 'staff', cinemaId: cinema.id }, admin.id),
      patch(`${admin.id}/role`, { role: 'staff', cinemaId: cinema.id }, other.id),
    ]);

    const [won, lost] = results.map(({ status }) => status).sort();
    expect(won).toBe(200);
    // 401 when the winner committed before the loser's session was checked.
    expect([401, 422]).toContain(lost);
    expect(await db<UserRow>('users').where({ role: 'admin' })).toHaveLength(1);
  });

  it('is for admins only', async () => {
    for (const path of [admin.id, `${admin.id}/role`]) {
      const res = await request(app)
        .patch(`/api/v1/admin/users/${path}`)
        .set('authorization', await bearer('manager'))
        .send({ fullName: 'X', role: 'staff' });
      expect(res.status).toBe(403);
    }
  });
});
