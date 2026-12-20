import { AccessTokenService } from '@/common/auth';
import { REFRESH_COOKIE } from '@/modules/auth';
import { AUTH_ERROR_CODE } from '@/modules/auth/auth.errors';
import type { ClientInfo } from '@/modules/auth/model/auth.model';
import { AuthRepository } from '@/modules/auth/model/auth.repository';
import { AuthService } from '@/modules/auth/services/auth.service';
import { UsersRepository } from '@/modules/users/model/users.repository';
import { useTestDb } from '@test/support/database';
import { makeUserRow } from '@test/support/factories/users';
import { createTestApp, testConfig } from '@test/support/helpers';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

const WEB_ORIGIN = 'http://localhost:5173';
const CHROME_WINDOWS_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SAFARI_IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

type SessionStateRow = {
  id: string;
  revoked_at: Date | null;
  revoked_reason: string | null;
};

describe('/me/sessions with a database', () => {
  const { db } = useTestDb();
  const tokens = new AccessTokenService(testConfig().auth.jwt);
  const auth = new AuthService(db, new UsersRepository(db), new AuthRepository(db), tokens);
  const app = () => createTestApp({ db });

  async function insertUser() {
    const row = makeUserRow();
    await db('users').insert({ ...row, email_verified_at: new Date() });
    return row;
  }

  async function openSession(
    userId: string,
    client: ClientInfo = { userAgent: null, ipAddress: null },
  ) {
    return db.transaction((trx) => auth.createSession(trx, userId, { remember: true, client }));
  }

  it('lists only active sessions of the caller, newest lastUsedAt first, with device and current flag', async () => {
    const caller = await insertUser();
    const otherUser = await insertUser();

    const desktop = await openSession(caller.id, {
      userAgent: CHROME_WINDOWS_UA,
      ipAddress: '203.113.148.10',
    });
    const phone = await openSession(caller.id, {
      userAgent: SAFARI_IPHONE_UA,
      ipAddress: '203.113.148.11',
    });
    const unknownDevice = await openSession(caller.id, {
      userAgent: 'custom-cli/1.0',
      ipAddress: null,
    });
    const expired = await openSession(caller.id);
    const revoked = await openSession(caller.id);
    await openSession(otherUser.id, { userAgent: CHROME_WINDOWS_UA, ipAddress: '198.51.100.5' });

    await db('auth_sessions').where({ id: desktop.session.id }).update({
      created_at: '2026-12-08T08:00:00.000Z',
      last_refreshed_at: '2026-12-10T11:30:00.000Z',
    });
    await db('auth_sessions').where({ id: phone.session.id }).update({
      created_at: '2026-12-09T08:00:00.000Z',
      last_refreshed_at: '2026-12-10T09:15:00.000Z',
    });
    await db('auth_sessions').where({ id: unknownDevice.session.id }).update({
      created_at: '2026-12-07T08:00:00.000Z',
      last_refreshed_at: '2026-12-07T08:00:00.000Z',
    });
    await db('auth_sessions')
      .where({ id: expired.session.id })
      .update({
        idle_expires_at: new Date(0),
      });
    await db('auth_sessions').where({ id: revoked.session.id }).update({
      revoked_at: '2026-12-10T07:00:00.000Z',
      revoked_reason: 'logout',
    });

    const res = await request(app())
      .get('/api/v1/me/sessions')
      .set('authorization', `Bearer ${phone.accessToken}`);

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data).toEqual([
      {
        id: desktop.session.id,
        device: 'Chrome on Windows',
        ipAddress: '203.113.148.10',
        createdAt: '2026-12-08T08:00:00.000Z',
        lastUsedAt: '2026-12-10T11:30:00.000Z',
        current: false,
      },
      {
        id: phone.session.id,
        device: 'Safari on iPhone',
        ipAddress: '203.113.148.11',
        createdAt: '2026-12-09T08:00:00.000Z',
        lastUsedAt: '2026-12-10T09:15:00.000Z',
        current: true,
      },
      {
        id: unknownDevice.session.id,
        device: 'Unknown device',
        ipAddress: null,
        createdAt: '2026-12-07T08:00:00.000Z',
        lastUsedAt: '2026-12-07T08:00:00.000Z',
        current: false,
      },
    ]);
    expect(JSON.stringify(res.body)).not.toContain('Mozilla/5.0');
  });

  it('revokes another session of the caller with session_deleted and blocks its refresh token', async () => {
    const caller = await insertUser();
    const current = await openSession(caller.id, {
      userAgent: CHROME_WINDOWS_UA,
      ipAddress: '203.113.148.10',
    });
    const otherDevice = await openSession(caller.id, {
      userAgent: SAFARI_IPHONE_UA,
      ipAddress: '203.113.148.11',
    });

    const del = await request(app())
      .delete(`/api/v1/me/sessions/${otherDevice.session.id}`)
      .set('authorization', `Bearer ${current.accessToken}`);

    expect(del.status).toBe(204);

    const row = await db<SessionStateRow>('auth_sessions')
      .where({ id: otherDevice.session.id })
      .first();
    expect(row?.revoked_at).toBeInstanceOf(Date);
    expect(row?.revoked_reason).toBe('session_deleted');

    const refreshRes = await request(app())
      .post('/api/v1/auth/refresh')
      .set('origin', WEB_ORIGIN)
      .set('cookie', `${REFRESH_COOKIE}=${otherDevice.refreshToken}`);
    expect(refreshRes.status).toBe(401);
    expect(refreshRes.body.code).toBe(AUTH_ERROR_CODE.INVALID_REFRESH_TOKEN);

    const listRes = await request(app())
      .get('/api/v1/me/sessions')
      .set('authorization', `Bearer ${current.accessToken}`);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].id).toBe(current.session.id);
  });

  it('returns 422 AUTH.CANNOT_REVOKE_CURRENT_SESSION when deleting the current session', async () => {
    const caller = await insertUser();
    const current = await openSession(caller.id);

    const res = await request(app())
      .delete(`/api/v1/me/sessions/${current.session.id}`)
      .set('authorization', `Bearer ${current.accessToken}`);

    expect(res.status).toBe(422);
    expect(res.body.code).toBe(AUTH_ERROR_CODE.CANNOT_REVOKE_CURRENT_SESSION);

    const row = await db<SessionStateRow>('auth_sessions')
      .where({ id: current.session.id })
      .first();
    expect(row?.revoked_at).toBeNull();
  });

  it('returns 404 AUTH.SESSION_NOT_FOUND for another user, unknown, expired, or revoked sessions', async () => {
    const caller = await insertUser();
    const otherUser = await insertUser();
    const current = await openSession(caller.id);
    const otherUserSession = await openSession(otherUser.id);
    const expired = await openSession(caller.id);
    const alreadyRevoked = await openSession(caller.id);

    await db('auth_sessions')
      .where({ id: expired.session.id })
      .update({
        idle_expires_at: new Date(0),
      });
    await db('auth_sessions').where({ id: alreadyRevoked.session.id }).update({
      revoked_at: '2026-12-10T07:00:00.000Z',
      revoked_reason: 'logout',
    });

    for (const targetId of [
      otherUserSession.session.id,
      '00000000-0000-4000-8000-000000000099',
      expired.session.id,
      alreadyRevoked.session.id,
    ]) {
      const res = await request(app())
        .delete(`/api/v1/me/sessions/${targetId}`)
        .set('authorization', `Bearer ${current.accessToken}`);

      expect(res.status).toBe(404);
      expect(res.body.code).toBe(AUTH_ERROR_CODE.SESSION_NOT_FOUND);
    }

    const otherRow = await db<SessionStateRow>('auth_sessions')
      .where({ id: otherUserSession.session.id })
      .first();
    expect(otherRow?.revoked_at).toBeNull();

    const revokedRow = await db<SessionStateRow>('auth_sessions')
      .where({ id: alreadyRevoked.session.id })
      .first();
    expect(revokedRow?.revoked_reason).toBe('logout');
  });
});
