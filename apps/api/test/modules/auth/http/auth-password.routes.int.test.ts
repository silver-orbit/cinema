import { AccessTokenService } from '@/common/auth';
import { REFRESH_COOKIE } from '@/modules/auth';
import { AUTH_ERROR_CODE } from '@/modules/auth/auth.errors';
import { AuthRepository } from '@/modules/auth/model/auth.repository';
import { AuthService } from '@/modules/auth/services/auth.service';
import { UsersRepository } from '@/modules/users/model/users.repository';
import { useTestDb } from '@test/support/database';
import { makeUserRow } from '@test/support/factories/users';
import { createTestApp, testConfig } from '@test/support/helpers';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';

const OLD_PASSWORD = 'old-password-123';
const NEW_PASSWORD = 'new-password-456';
const WEB_ORIGIN = 'http://localhost:5173';

type SessionStateRow = {
  id: string;
  revoked_at: Date | null;
  revoked_reason: string | null;
};

describe('POST /auth/password/change with a database', () => {
  const { db } = useTestDb();
  const tokens = new AccessTokenService(testConfig().auth.jwt);
  const auth = new AuthService(db, new UsersRepository(db), new AuthRepository(db), tokens);
  const app = () => createTestApp({ db });

  let oldPasswordHash: string;

  beforeAll(async () => {
    oldPasswordHash = await bcrypt.hash(OLD_PASSWORD, 4);
  });

  async function insertUser({ withPassword = true }: { withPassword?: boolean } = {}) {
    const row = makeUserRow();
    await db('users').insert({ ...row, email_verified_at: new Date() });
    if (withPassword) {
      await db('auth_identities').insert({
        user_id: row.id,
        provider: 'password',
        subject: row.id,
        secret_hash: oldPasswordHash,
      });
    } else {
      await db('auth_identities').insert({
        user_id: row.id,
        provider: 'google',
        subject: `google-${row.id}`,
      });
    }
    return row;
  }

  async function openSession(userId: string) {
    return db.transaction((trx) =>
      auth.createSession(trx, userId, {
        remember: true,
        client: { userAgent: null, ipAddress: null },
      }),
    );
  }

  it('updates the password hash, keeps the current session, and revokes other devices with password_changed', async () => {
    const user = await insertUser();
    const currentDevice = await openSession(user.id);
    const otherDevice = await openSession(user.id);

    const changeRes = await request(app())
      .post('/api/v1/auth/password/change')
      .set('authorization', `Bearer ${currentDevice.accessToken}`)
      .send({ currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD });

    expect(changeRes.status).toBe(204);

    // Other device is revoked with reason 'password_changed' and cannot refresh.
    const otherRow = await db<SessionStateRow>('auth_sessions')
      .where({ id: otherDevice.session.id })
      .first();
    expect(otherRow?.revoked_at).toBeInstanceOf(Date);
    expect(otherRow?.revoked_reason).toBe('password_changed');

    const otherRefresh = await request(app())
      .post('/api/v1/auth/refresh')
      .set('origin', WEB_ORIGIN)
      .set('cookie', `${REFRESH_COOKIE}=${otherDevice.refreshToken}`);
    expect(otherRefresh.status).toBe(401);
    expect(otherRefresh.body.code).toBe(AUTH_ERROR_CODE.INVALID_REFRESH_TOKEN);

    // Current device stays active and can still refresh.
    const currentRow = await db<SessionStateRow>('auth_sessions')
      .where({ id: currentDevice.session.id })
      .first();
    expect(currentRow?.revoked_at).toBeNull();

    const currentRefresh = await request(app())
      .post('/api/v1/auth/refresh')
      .set('origin', WEB_ORIGIN)
      .set('cookie', `${REFRESH_COOKIE}=${currentDevice.refreshToken}`);
    expect(currentRefresh.status).toBe(200);

    // Old password no longer signs in; new password succeeds.
    const oldLogin = await request(app())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: OLD_PASSWORD });
    expect(oldLogin.status).toBe(401);
    expect(oldLogin.body.code).toBe(AUTH_ERROR_CODE.INVALID_CREDENTIALS);

    const newLogin = await request(app())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: NEW_PASSWORD });
    expect(newLogin.status).toBe(200);
  });

  it('returns 422 AUTH.CURRENT_PASSWORD_INVALID without revoking sessions on a wrong current password', async () => {
    const user = await insertUser();
    const currentDevice = await openSession(user.id);
    const otherDevice = await openSession(user.id);

    const res = await request(app())
      .post('/api/v1/auth/password/change')
      .set('authorization', `Bearer ${currentDevice.accessToken}`)
      .send({ currentPassword: 'wrong-password', newPassword: NEW_PASSWORD });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe(AUTH_ERROR_CODE.CURRENT_PASSWORD_INVALID);

    const otherRow = await db<SessionStateRow>('auth_sessions')
      .where({ id: otherDevice.session.id })
      .first();
    expect(otherRow?.revoked_at).toBeNull();
  });

  it('returns 422 AUTH.PASSWORD_UNCHANGED when newPassword matches currentPassword', async () => {
    const user = await insertUser();
    const currentDevice = await openSession(user.id);

    const res = await request(app())
      .post('/api/v1/auth/password/change')
      .set('authorization', `Bearer ${currentDevice.accessToken}`)
      .send({ currentPassword: OLD_PASSWORD, newPassword: OLD_PASSWORD });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe(AUTH_ERROR_CODE.PASSWORD_UNCHANGED);
  });

  it('returns 422 AUTH.PASSWORD_NOT_SET for a Google-only account', async () => {
    const user = await insertUser({ withPassword: false });
    const currentDevice = await openSession(user.id);

    const res = await request(app())
      .post('/api/v1/auth/password/change')
      .set('authorization', `Bearer ${currentDevice.accessToken}`)
      .send({ currentPassword: 'anything', newPassword: NEW_PASSWORD });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe(AUTH_ERROR_CODE.PASSWORD_NOT_SET);
  });
});
