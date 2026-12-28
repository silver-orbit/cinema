import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { useTestDb } from '@test/support/database';
import { makeUser, makeUserRow } from '@test/support/factories/users';
import { adminBearer, bearer, createTestApp } from '@test/support/helpers';

const user = makeUser({
  email: 'an@example.com',
  fullName: 'An',
  dateOfBirth: '2000-02-29',
});

describe('users routes', () => {
  const app = createTestApp();

  it('require authentication', async () => {
    const res = await request(app).get('/api/v1/admin/users');

    expect(res.status).toBe(401);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
  });

  it('are for admins only', async () => {
    const res = await request(app)
      .get('/api/v1/admin/users')
      .set('authorization', await bearer('manager'));

    expect(res.status).toBe(403);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.code).toBe('FORBIDDEN');
  });
});

describe('users with a database', () => {
  const ctx = useTestDb();
  const admin = makeUserRow();
  beforeEach(async () => {
    await ctx.db('users').insert({ ...admin, role: 'admin', created_at: '2000-01-01T00:00:00Z' });
  });
  const emails = (res: request.Response) =>
    (res.body as { data: { email: string }[] }).data.map((u) => u.email);

  it('validates sort fields for a signed-in admin', async () => {
    const res = await request(createTestApp({ db: ctx.db }))
      .get('/api/v1/admin/users?sort=passwordHash:asc')
      .set('authorization', await adminBearer(ctx.db, admin.id));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION');
  });

  it('lists users for an admin, newest first, without secrets', async () => {
    await ctx.db('users').insert([
      { email: 'old@example.com', full_name: 'Old', created_at: '2026-01-01T00:00:00Z' },
      { email: 'new@example.com', full_name: 'New', date_of_birth: '1999-12-31' },
    ]);

    const res = await request(createTestApp({ db: ctx.db }))
      .get('/api/v1/admin/users')
      .set('authorization', await adminBearer(ctx.db, admin.id));

    expect(res.status).toBe(200);
    expect(res.body.meta).toMatchObject({ total: 3, page: 1, limit: 20 });
    expect(emails(res)).toEqual(['new@example.com', 'old@example.com', admin.email]);
    expect(res.body.data[0]).toMatchObject({
      dateOfBirth: '1999-12-31',
      emailVerified: false,
    });
    expect(JSON.stringify(res.body)).not.toMatch(/hash|secret/i);
  });

  it('returns an individual user with a date-only birthday', async () => {
    await ctx.db('users').insert({
      id: user.id,
      email: user.email,
      full_name: user.fullName,
      date_of_birth: user.dateOfBirth,
    });

    const res = await request(createTestApp({ db: ctx.db }))
      .get(`/api/v1/admin/users/${user.id}`)
      .set('authorization', await adminBearer(ctx.db, admin.id));

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data).toMatchObject({ id: user.id, dateOfBirth: user.dateOfBirth });
    expect(res.body.data).toHaveProperty('cinemaId', null);
  });

  it('breaks ties by id, so pages neither skip nor repeat rows', async () => {
    const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    await ctx.db('users').insert(
      [3, 1, 4, 2].map((n) => ({
        id: id(n),
        email: `u${n}@example.com`,
        full_name: `U${n}`,
        created_at: '2026-01-01T00:00:00Z',
      })),
    );
    const app = createTestApp({ db: ctx.db });
    const page = async (n: number) => {
      const res = await request(app)
        .get(`/api/v1/admin/users?limit=2&page=${n}`)
        .set('authorization', await adminBearer(ctx.db, admin.id));
      return (res.body as { data: { id: string }[] }).data.map((u) => u.id);
    };

    expect(await page(1)).toEqual([id(1), id(2)]);
    expect(await page(2)).toEqual([id(3), id(4)]);
  });

  it('matches % and _ literally in q', async () => {
    await ctx.db('users').insert([
      { email: 'a_b@example.com', full_name: 'Under' },
      { email: 'axb@example.com', full_name: 'Other' },
    ]);

    const res = await request(createTestApp({ db: ctx.db }))
      .get('/api/v1/admin/users?q=a_b')
      .set('authorization', await adminBearer(ctx.db, admin.id));

    expect(emails(res)).toEqual(['a_b@example.com']);
  });

  it('filters by emailVerified and returns the providers', async () => {
    await ctx.db('users').insert([
      { id: user.id, email: 'yes@example.com', full_name: 'Yes', email_verified_at: new Date() },
      { email: 'no@example.com', full_name: 'No' },
    ]);
    await ctx
      .db('auth_identities')
      .insert({ user_id: user.id, provider: 'google', subject: 'google-sub-1' });
    const app = createTestApp({ db: ctx.db });
    const list = async (emailVerified: boolean) =>
      request(app)
        .get(`/api/v1/admin/users?emailVerified=${emailVerified}`)
        .set('authorization', await adminBearer(ctx.db, admin.id));

    const verified = await list(true);
    expect(emails(verified)).toEqual(['yes@example.com']);
    expect(verified.body.data[0]).toMatchObject({ providers: ['google'], hasPassword: false });
    expect(verified.body.meta.total).toBe(1);
    expect(emails(await list(false))).toEqual(['no@example.com', admin.email]);
  });

  it('returns 404 USER.NOT_FOUND for an unknown id', async () => {
    const res = await request(createTestApp({ db: ctx.db }))
      .get('/api/v1/admin/users/00000000-0000-4000-8000-000000000099')
      .set('authorization', await adminBearer(ctx.db, admin.id));

    expect(res.status).toBe(404);
    expect(res.body.code).toBe('USER.NOT_FOUND');
  });
});
