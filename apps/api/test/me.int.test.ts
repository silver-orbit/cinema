import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { useTestDb } from './database';
import { makeUserRow } from './factories/users';
import { bearer, createTestApp } from './helpers';

describe('/me with a database', () => {
  const ctx = useTestDb();
  const app = () => createTestApp({ db: ctx.db });

  async function insertUser({ password = false } = {}) {
    const row = makeUserRow();
    await ctx.db('users').insert({
      ...row,
      phone: '0901234567',
      date_of_birth: '2000-02-29',
      email_verified_at: '2026-12-01T00:00:00Z',
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    });
    if (password) {
      await ctx.db('auth_identities').insert({
        user_id: row.id,
        provider: 'password',
        subject: row.id,
        secret_hash: '$2b$12$not-a-real-hash',
      });
    }
    return row;
  }

  it('returns the signed-in user without secrets', async () => {
    const user = await insertUser({ password: true });

    const res = await request(app())
      .get('/api/v1/me')
      .set('authorization', await bearer('customer', user.id));

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data).toEqual({
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      phone: '0901234567',
      dateOfBirth: '2000-02-29',
      role: 'customer',
      emailVerified: true,
      hasPassword: true,
      createdAt: '2026-12-01T00:00:00.000Z',
    });
    expect(JSON.stringify(res.body)).not.toMatch(/hash|secret/i);
  });

  it('reports hasPassword false for a user without a password identity', async () => {
    const user = await insertUser();

    const res = await request(app())
      .get('/api/v1/me')
      .set('authorization', await bearer('customer', user.id));

    expect(res.body.data.hasPassword).toBe(false);
  });

  it('returns 401 when the token belongs to no user', async () => {
    const res = await request(app())
      .get('/api/v1/me')
      .set('authorization', await bearer('customer', '00000000-0000-4000-8000-000000000099'));

    expect(res.status).toBe(401);
  });

  it('updates only the fields sent and ignores role, status and email', async () => {
    const user = await insertUser();

    const res = await request(app())
      .patch('/api/v1/me')
      .set('authorization', await bearer('customer', user.id))
      .send({ fullName: '  An  ', phone: null, role: 'admin', status: 'banned', email: 'x@a.vn' });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      fullName: 'An',
      phone: null,
      dateOfBirth: '2000-02-29',
      email: user.email,
      role: 'customer',
    });

    const row = await ctx
      .db<{
        id: string;
        full_name: string;
        phone: string | null;
        role: string;
        status: string;
        updated_at: Date;
      }>('users')
      .where({ id: user.id })
      .first();
    expect(row).toMatchObject({ full_name: 'An', phone: null, role: 'customer', status: 'active' });
    expect(row?.updated_at.toISOString()).not.toBe('2026-12-01T00:00:00.000Z');
  });
});
