import bcrypt from 'bcrypt';
import request from 'supertest';
import { expect, it } from 'vitest';
import { useTestDb } from '@test/support/database';
import { guestCookie, seedPaidOrder } from '@test/support/factories/orders';
import { makeUserRow } from '@test/support/factories/users';
import { createTestApp } from '@test/support/helpers';

const PASSWORD = 'correct horse battery';
const WEB_ORIGIN = 'http://localhost:5173';
const SECRET_FIELD = /(password|secret|token|session)_?(hash|digest)/i;
const { db } = useTestDb();
const app = createTestApp({ db });

it('keeps password and token hashes out of account, admin and order responses', async () => {
  const { orderId, token } = await seedPaidOrder(db);
  const admin = makeUserRow();
  await db('users').insert({ ...admin, role: 'admin', email_verified_at: new Date() });
  await db('auth_identities').insert({
    user_id: admin.id,
    provider: 'password',
    subject: admin.id,
    secret_hash: await bcrypt.hash(PASSWORD, 4),
  });

  const login = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: admin.email, password: PASSWORD })
    .expect(200);
  const cookie = (login.headers['set-cookie'] as unknown as string[])
    .map((value) => value.split(';')[0])
    .join('; ');
  const refresh = await request(app)
    .post('/api/v1/auth/refresh')
    .set('origin', WEB_ORIGIN)
    .set('cookie', cookie)
    .expect(200);
  const authorization = `Bearer ${refresh.body.data.accessToken}`;
  const responses = [login, refresh];
  for (const path of [
    '/me',
    '/me/sessions',
    '/auth/password/options',
    '/admin/users',
    `/admin/users/${admin.id}`,
    '/admin/orders',
    `/admin/orders/${orderId}`,
    '/admin/audit-logs',
  ])
    responses.push(
      await request(app).get(`/api/v1${path}`).set('authorization', authorization).expect(200),
    );
  responses.push(
    await request(app)
      .get(`/api/v1/orders/${orderId}`)
      .set('cookie', guestCookie(token))
      .expect(200),
  );

  const stored: string[] = [
    ...(await db('auth_identities').pluck('secret_hash')),
    ...(await db('auth_refresh_tokens').pluck('token_digest')),
    ...(await db('orders').pluck('guest_session_hash')),
  ];
  expect(stored).toHaveLength(4);
  for (const { text } of responses) {
    expect(text).not.toMatch(SECRET_FIELD);
    for (const hash of stored) expect(text).not.toContain(hash);
  }
});
