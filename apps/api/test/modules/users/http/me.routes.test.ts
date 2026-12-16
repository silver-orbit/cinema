import type { Role } from '@repo/contracts';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { bearer, createTestApp } from '@test/support/helpers';

describe('/me routes without a database', () => {
  const app = createTestApp();

  it.each([
    ['get', '/api/v1/me'],
    ['patch', '/api/v1/me'],
    ['post', '/api/v1/me/email'],
    ['post', '/api/v1/me/email/confirm'],
    ['get', '/api/v1/me/sessions'],
    ['delete', '/api/v1/me/sessions/00000000-0000-4000-8000-000000000001'],
  ] as const)('%s %s requires authentication and is never cached', async (method, path) => {
    const res = await request(app)[method](path);

    expect(res.status).toBe(401);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
  });

  // A 400 means the request passed authorization (403 comes first) and stopped before the database.
  it.each<Role>(['customer', 'staff', 'manager', 'admin'])(
    'lets a %s update their profile',
    async (role) => {
      const res = await request(app)
        .patch('/api/v1/me')
        .set('authorization', await bearer(role))
        .send({ phone: '123' });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION');
      expect(res.body.errors).toEqual([expect.objectContaining({ field: 'phone' })]);
    },
  );

  it('rejects a body with nothing to change', async () => {
    const res = await request(app)
      .patch('/api/v1/me')
      .set('authorization', await bearer('customer'))
      .send({ role: 'admin' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION');
  });

  it('rejects a malformed session id on DELETE /me/sessions/:id with 400', async () => {
    const res = await request(app)
      .delete('/api/v1/me/sessions/not-a-uuid')
      .set('authorization', await bearer('customer'));

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION');
    expect(res.body.errors).toEqual([expect.objectContaining({ field: 'id' })]);
  });

  it('validates newEmail and OTP code on /me/email routes before touching stores', async () => {
    const badEmail = await request(app)
      .post('/api/v1/me/email')
      .set('authorization', await bearer('customer'))
      .send({ newEmail: 'invalid' });
    expect(badEmail.status).toBe(400);
    expect(badEmail.body.code).toBe('VALIDATION');
    expect(badEmail.body.errors).toEqual([expect.objectContaining({ field: 'newEmail' })]);

    const badCode = await request(app)
      .post('/api/v1/me/email/confirm')
      .set('authorization', await bearer('customer'))
      .send({ code: '123' });
    expect(badCode.status).toBe(400);
    expect(badCode.body.code).toBe('VALIDATION');
    expect(badCode.body.errors).toEqual([expect.objectContaining({ field: 'code' })]);
  });

  it.each<Exclude<Role, 'customer'>>(['staff', 'manager', 'admin'])(
    'returns 403 FORBIDDEN when a %s tries to change email via /me/email',
    async (role) => {
      const token = await bearer(role);

      const reqRes = await request(app)
        .post('/api/v1/me/email')
        .set('authorization', token)
        .send({ newEmail: 'next@example.com' });
      expect(reqRes.status).toBe(403);
      expect(reqRes.body.code).toBe('FORBIDDEN');

      const confirmRes = await request(app)
        .post('/api/v1/me/email/confirm')
        .set('authorization', token)
        .send({ code: '123456' });
      expect(confirmRes.status).toBe(403);
      expect(confirmRes.body.code).toBe('FORBIDDEN');
    },
  );
});
