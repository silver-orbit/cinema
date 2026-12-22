import { type User } from '@/modules/users';
import { UsersRepository } from '@/modules/users/model/users.repository';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, bearer, createTestApp } from '@test/support/helpers';
import bcrypt from 'bcrypt';
import type { Knex } from 'knex';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const PASSWORD = 'correct horse battery';
const WEB_ORIGIN = 'http://localhost:5173';
const { db } = useTestDb();
const cinema = makeCinemaRow();

type LogRow = { actor_id: string; target_id: string; action: string; reason: string | null };

async function insertUser(role: User['role']) {
  const user = makeUserRow();
  await db('users').insert({
    ...user,
    cinema_id: role === 'staff' || role === 'manager' ? cinema.id : null,
    role,
    email_verified_at: new Date(),
  });
  await db('auth_identities').insert({
    user_id: user.id,
    provider: 'password',
    subject: user.id,
    secret_hash: await bcrypt.hash(PASSWORD, 4),
  });
  return user;
}

describe('ban and unban', () => {
  const app = createTestApp({ db });
  let admin: { id: string };
  beforeEach(async () => {
    await db('cinemas').insert(cinema);
    admin = await insertUser('admin');
  });

  const post = async (path: string, body?: object, actorId = admin.id) =>
    request(app)
      .post(`/api/v1/admin/users/${path}`)
      .set('authorization', await adminBearer(db, actorId))
      .send(body);
  const login = (email: string) =>
    request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });

  it.each(['ban', 'refresh'] as const)(
    'revokes the session when %s obtains the user lock first',
    async (first) => {
      const user = await insertUser('customer');
      const signedIn = await login(user.email).expect(200);
      const cookie = (signedIn.headers['set-cookie'] as unknown as string[])
        .map((value) => value.split(';')[0])
        .join('; ');
      const refresh = () =>
        request(app)
          .post('/api/v1/auth/refresh')
          .set('origin', WEB_ORIGIN)
          .set('cookie', cookie)
          .then((res) => res);
      const ban = () => post(user.id + '/ban', { reason: 'Spam bookings' });
      const { lockById, lockForAdminWrite } = UsersRepository.prototype;
      const refreshLock = vi.spyOn(UsersRepository.prototype, 'lockById');
      const banLock = vi.spyOn(UsersRepository.prototype, 'lockForAdminWrite');
      let banning: Promise<request.Response> | undefined;
      let refreshing: Promise<request.Response> | undefined;
      try {
        // Start the competing request only after PostgreSQL has granted the first lock.
        if (first === 'ban') {
          banLock.mockImplementationOnce(async function (
            this: UsersRepository<Knex.Transaction>,
            ...args
          ) {
            const rows = await lockForAdminWrite.call(this, ...args);
            refreshing = refresh();
            await vi.waitFor(() => expect(refreshLock).toHaveBeenCalledWith(user.id));
            return rows;
          });
          banning = ban();
          await banning;
        } else {
          refreshLock.mockImplementationOnce(async function (
            this: UsersRepository<Knex.Transaction>,
            ...args
          ) {
            const row = await lockById.call(this, ...args);
            banning = ban();
            await vi.waitFor(() => expect(banLock).toHaveBeenCalledWith(admin.id, user.id, true));
            return row;
          });
          refreshing = refresh();
          await refreshing;
        }
        expect((await banning)?.status).toBe(200);
        const res = await refreshing;
        expect(res?.status).toBe(first === 'ban' ? 401 : 200);
        if (first === 'ban') expect(res?.body.code).toBe('AUTH.INVALID_REFRESH_TOKEN');
        expect(
          await db('auth_sessions').where({ user_id: user.id }).pluck('revoked_reason'),
        ).toEqual(['account_banned']);
      } finally {
        await Promise.allSettled([banning, refreshing]);
        refreshLock.mockRestore();
        banLock.mockRestore();
      }
    },
  );

  it('blocks refresh and login while banned, and allows login after unban', async () => {
    const user = await insertUser('customer');
    const signedIn = await login(user.email);
    expect(signedIn.status).toBe(200);
    const cookie = signedIn.headers['set-cookie'] as unknown as string[];
    const refreshCookie = cookie.map((value) => value.split(';')[0]).join('; ');

    const banned = await post(`${user.id}/ban`, { reason: 'Spam bookings' });
    expect(banned.status).toBe(200);
    expect(banned.body.data.status).toBe('banned');

    const refreshed = await request(app)
      .post('/api/v1/auth/refresh')
      .set('origin', WEB_ORIGIN)
      .set('cookie', refreshCookie);
    expect(refreshed.status).toBe(401);
    expect(refreshed.body.code).toBe('AUTH.INVALID_REFRESH_TOKEN');
    const blocked = await login(user.email);
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('AUTH.ACCOUNT_BANNED');

    const unbanned = await post(`${user.id}/unban`);
    expect(unbanned.status).toBe(200);
    expect(unbanned.body.data.status).toBe('active');
    expect((await login(user.email)).status).toBe(200);

    const logs = await db<LogRow>('audit_logs').orderBy('created_at').select();
    expect(logs).toMatchObject([
      { actor_id: admin.id, target_id: user.id, action: 'user.ban', reason: 'Spam bookings' },
      { actor_id: admin.id, target_id: user.id, action: 'user.unban', reason: null },
    ]);
  });

  it('accepts a ban without a body', async () => {
    const user = await insertUser('staff');

    const res = await post(`${user.id}/ban`);

    expect(res.status).toBe(200);
    expect(await db<LogRow>('audit_logs').first()).toMatchObject({ reason: null });
  });

  it('locks the actor and target before unbanning a user', async () => {
    const user = await insertUser('customer');
    await db('users').where({ id: user.id }).update({ status: 'banned' });

    const updateStatus = UsersRepository.prototype.updateStatus;
    const lockedIds: string[] = [];
    const update = vi.spyOn(UsersRepository.prototype, 'updateStatus');
    update.mockImplementationOnce(async function (
      this: UsersRepository<Knex.Transaction>,
      ...args
    ) {
      for (const id of [admin.id, user.id]) {
        try {
          await db('users').where({ id }).forUpdate().noWait().first('id');
        } catch (error) {
          if ((error as { code?: string }).code !== '55P03') throw error;
          lockedIds.push(id);
        }
      }
      return updateStatus.call(this, ...args);
    });

    try {
      expect((await post(`${user.id}/unban`)).status).toBe(200);
      expect(lockedIds).toEqual([admin.id, user.id]);
    } finally {
      update.mockRestore();
    }
  });

  it('returns 409 for a repeated ban or unban, and 422 for yourself', async () => {
    const user = await insertUser('customer');

    expect((await post(`${user.id}/unban`)).body.code).toBe('USER.ALREADY_ACTIVE');
    await post(`${user.id}/ban`);
    const again = await post(`${user.id}/ban`);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('USER.ALREADY_BANNED');
    const self = await post(`${admin.id}/ban`);
    expect(self.status).toBe(422);
    expect(self.body.code).toBe('USER.CANNOT_BAN_SELF');
  });

  it('keeps one active admin when both requests pass authentication before the first ban commits', async () => {
    const other = await insertUser('admin');
    const first = await adminBearer(db, admin.id);
    const second = await adminBearer(db, other.id);
    const { lockForAdminWrite } = UsersRepository.prototype;
    const lock = vi.spyOn(UsersRepository.prototype, 'lockForAdminWrite');
    let competing: Promise<request.Response> | undefined;
    try {
      lock.mockImplementationOnce(async function (
        this: UsersRepository<Knex.Transaction>,
        ...args
      ) {
        const rows = await lockForAdminWrite.call(this, ...args);
        competing = request(app)
          .post('/api/v1/admin/users/' + admin.id + '/ban')
          .set('authorization', second)
          .send({})
          .then((res) => res);
        await vi.waitFor(() => expect(lock).toHaveBeenCalledWith(other.id, admin.id, true), {
          timeout: 3000,
        });
        return rows;
      });
      await request(app)
        .post('/api/v1/admin/users/' + other.id + '/ban')
        .set('authorization', first)
        .send({})
        .expect(200);
      expect(await competing).toMatchObject({ status: 422, body: { code: 'USER.LAST_ADMIN' } });
      expect(await db('users').where({ role: 'admin', status: 'active' }).pluck('id')).toEqual([
        admin.id,
      ]);
      expect(await db('audit_logs').where({ action: 'user.ban' }).pluck('target_id')).toEqual([
        other.id,
      ]);
    } finally {
      lock.mockRestore();
      await Promise.allSettled([competing]);
    }
  });

  it('rejects the old session when the other admin has already committed the ban', async () => {
    const other = await insertUser('admin');
    const token = await adminBearer(db, other.id);
    expect((await post(other.id + '/ban')).status).toBe(200);
    const denied = await request(app)
      .post('/api/v1/admin/users/' + admin.id + '/ban')
      .set('authorization', token)
      .send({})
      .expect(401);
    expect(denied.body.code).toBe('UNAUTHORIZED');
    expect(await db('auth_sessions').where({ user_id: other.id }).pluck('revoked_reason')).toEqual([
      'account_banned',
    ]);
    expect(await db('users').where({ role: 'admin', status: 'active' }).pluck('id')).toEqual([
      admin.id,
    ]);
  });

  it('is for admins only', async () => {
    for (const action of ['ban', 'unban']) {
      const res = await request(app)
        .post(`/api/v1/admin/users/${admin.id}/${action}`)
        .set('authorization', await bearer('manager'));
      expect(res.status).toBe(403);
    }
  });
});
