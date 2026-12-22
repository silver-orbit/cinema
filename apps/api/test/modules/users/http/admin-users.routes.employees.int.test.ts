import { AuthRepository } from '@/modules/auth/model/auth.repository';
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

type LogRow = { actor_id: string; target_id: string; action: string; changes: unknown };
type IdentityRow = { user_id: string; provider: string };
type SessionRow = { user_id: string; revoked_reason: string | null };

const employee = {
  email: 'LeTan@Cinova.vn',
  fullName: 'Le Tan',
  role: 'staff',
  password: 'first-password',
  cinemaId: cinema.id,
};

describe('employee accounts', () => {
  const app = createTestApp({ db });
  let admin: { id: string };
  beforeEach(async () => {
    await db('cinemas').insert(cinema);
    admin = makeUserRow();
    await db('users').insert({ ...admin, role: 'admin' });
  });

  const post = async (path: string, body: object) =>
    request(app)
      .post(`/api/v1/admin/users${path}`)
      .set('authorization', await adminBearer(db, admin.id))
      .send(body);
  const login = (password: string) =>
    request(app).post('/api/v1/auth/login').send({ email: 'letan@cinova.vn', password });

  it('creates an employee who can sign in, then resets their password', async () => {
    const created = await post('', employee);
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      email: 'letan@cinova.vn',
      role: 'staff',
      emailVerified: true,
      hasPassword: true,
      providers: ['password'],
    });
    expect(JSON.stringify(created.body)).not.toMatch(/first-password|hash/i);
    const userId = (created.body as { data: { id: string } }).data.id;
    expect((await login('first-password')).status).toBe(200);

    const reset = await post(`/${userId}/password`, { newPassword: 'second-password' });
    expect(reset.status).toBe(204);
    const session = await db<SessionRow>('auth_sessions').where({ user_id: userId }).first();
    expect(session?.revoked_reason).toBe('password_reset');
    expect((await login('first-password')).status).toBe(401);
    expect((await login('second-password')).status).toBe(200);

    const logs = await db<LogRow>('audit_logs').orderBy('created_at').select();
    expect(logs).toMatchObject([
      { actor_id: admin.id, target_id: userId, action: 'user.create' },
      { actor_id: admin.id, target_id: userId, action: 'user.password_reset', changes: null },
    ]);
    expect(JSON.stringify(logs)).not.toMatch(/password"|\$2b\$/);
  });

  it('returns 409 for a taken email and 400 for a customer', async () => {
    await post('', employee);

    const taken = await post('', { ...employee, email: 'letan@cinova.vn' });
    expect(taken.status).toBe(409);
    expect(taken.body.code).toBe('USER.EMAIL_TAKEN');
    const customer = await post('', { ...employee, email: 'new@cinova.vn', role: 'customer' });
    expect(customer.status).toBe(400);
  });

  it('gives a password to an employee who only signs in with Google', async () => {
    const user = makeUserRow();
    await db('users').insert({ ...user, role: 'staff', cinema_id: cinema.id });
    await db('auth_identities').insert({ user_id: user.id, provider: 'google', subject: 'sub-1' });

    const res = await post(`/${user.id}/password`, { newPassword: 'new-password' });

    expect(res.status).toBe(204);
    const identities = await db<IdentityRow>('auth_identities')
      .where({ user_id: user.id })
      .orderBy('provider');
    expect(identities.map(({ provider }) => provider)).toEqual(['google', 'password']);
  });

  it('rejects a password reset for a customer', async () => {
    const customer = makeUserRow();
    await db('users').insert(customer);
    await db('auth_identities').insert({
      user_id: customer.id,
      provider: 'google',
      subject: 'sub-2',
    });

    const res = await post(`/${customer.id}/password`, { newPassword: 'new-password' });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
    const identities = await db<IdentityRow>('auth_identities').where({ user_id: customer.id });
    expect(identities.map(({ provider }) => provider)).toEqual(['google']);
    expect(await db('audit_logs').where({ target_id: customer.id })).toEqual([]);
  });

  it('locks the actor and employee before writing the password identity', async () => {
    const staff = makeUserRow();
    await db('users').insert({ ...staff, role: 'staff', cinema_id: cinema.id });

    const lockPasswordIdentity = AuthRepository.prototype.lockPasswordIdentity;
    const lockedIds: string[] = [];
    const probe = vi.spyOn(AuthRepository.prototype, 'lockPasswordIdentity');
    probe.mockImplementationOnce(async function (this: AuthRepository<Knex.Transaction>, ...args) {
      for (const id of [admin.id, staff.id]) {
        try {
          await db('users').where({ id }).forUpdate().noWait().first('id');
        } catch (error) {
          if ((error as { code?: string }).code !== '55P03') throw error;
          lockedIds.push(id);
        }
      }
      return lockPasswordIdentity.call(this, ...args);
    });

    try {
      expect((await post(`/${staff.id}/password`, { newPassword: 'new-password' })).status).toBe(
        204,
      );
      expect(lockedIds).toEqual([admin.id, staff.id]);
    } finally {
      probe.mockRestore();
    }
  });

  it('returns 404 when resetting the password of an unknown user', async () => {
    const res = await post(`/${randomUUID()}/password`, { newPassword: 'new-password' });

    expect(res.status).toBe(404);
    expect(res.body.code).toBe('USER.NOT_FOUND');
  });

  it('is for admins only', async () => {
    for (const path of ['', `/${admin.id}/password`]) {
      const res = await request(app)
        .post(`/api/v1/admin/users${path}`)
        .set('authorization', await bearer('manager'))
        .send(employee);
      expect(res.status).toBe(403);
    }
  });
});
