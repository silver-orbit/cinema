import { AccessTokenService } from '@/common/auth';
import { AuthRepository } from '@/modules/auth/model/auth.repository';
import { AuthService } from '@/modules/auth/services/auth.service';
import { hasCurrentAccess } from '@/modules/auth/services/check-access';
import { AccessScopesReader } from '@/modules/users/model/access-scopes.reader';
import { UsersRepository } from '@/modules/users/model/users.repository';
import { useTestDb } from '@test/support/database';
import { makeUserRow } from '@test/support/factories/users';
import { testConfig } from '@test/support/helpers';
import { describe, expect, it } from 'vitest';

describe('session service', () => {
  const { db } = useTestDb();
  const tokens = new AccessTokenService(testConfig().auth.jwt);
  const auth = new AuthService(db, new UsersRepository(db), new AuthRepository(db), tokens);
  const options = { remember: false, client: { userAgent: null, ipAddress: null } };

  async function insertUser() {
    const user = makeUserRow();
    await db('users').insert({ ...user, email_verified_at: new Date() });
    return user;
  }

  it('creates a session and signs a token for it in the caller transaction', async () => {
    const user = makeUserRow();
    const result = await db.transaction(async (trx) => {
      await trx('users').insert({ ...user, email_verified_at: new Date() });
      return auth.createSession(trx, user.id, options);
    });

    expect(await tokens.verify(result.accessToken)).toEqual({
      userId: user.id,
      sessionId: result.session.id,
      role: 'customer',
    });
    expect(await db('auth_refresh_tokens').where({ session_id: result.session.id })).toHaveLength(
      1,
    );
  });

  it('revokes active sessions except the requested session', async () => {
    const user = await insertUser();
    const keep = await db.transaction((trx) => auth.createSession(trx, user.id, options));
    const revoke = await db.transaction((trx) => auth.createSession(trx, user.id, options));
    const expired = await db.transaction((trx) => auth.createSession(trx, user.id, options));
    const revoked = await db.transaction((trx) => auth.createSession(trx, user.id, options));
    await db('auth_sessions')
      .where({ id: expired.session.id })
      .update({ idle_expires_at: new Date(0) });
    const revokedAt = new Date('2026-01-01T00:00:00Z');
    await db('auth_sessions').where({ id: revoked.session.id }).update({
      revoked_at: revokedAt,
      revoked_reason: 'session_limit',
    });

    await expect(
      db.transaction((trx) =>
        auth.revokeSessions(trx, user.id, 'password_changed', { exceptSessionId: keep.session.id }),
      ),
    ).resolves.toBe(1);

    const sessions = await db('auth_sessions').where({ user_id: user.id });
    expect(sessions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: keep.session.id, revoked_at: null }),
        expect.objectContaining({ id: revoke.session.id, revoked_reason: 'password_changed' }),
        expect.objectContaining({ id: expired.session.id, revoked_at: null }),
        expect.objectContaining({
          id: revoked.session.id,
          revoked_at: revokedAt,
          revoked_reason: 'session_limit',
        }),
      ]),
    );
  });

  it('rolls back creation and revocation when the caller transaction fails', async () => {
    const user = await insertUser();
    const initial = await db.transaction((trx) => auth.createSession(trx, user.id, options));

    await expect(
      db.transaction(async (trx) => {
        await auth.revokeSessions(trx, user.id, 'password_reset');
        await auth.createSession(trx, user.id, options);
        throw new Error('Caller failed');
      }),
    ).rejects.toThrow('Caller failed');

    const sessions = await db('auth_sessions').where({ user_id: user.id });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ id: initial.session.id, revoked_at: null });
    expect(await db('auth_refresh_tokens')).toHaveLength(1);
  });

  it.each([
    [-1, true],
    [0, false],
    [1, false],
  ] as const)(
    'checks session expiry at offset %i using the access clock',
    async (offset, expected) => {
      const user = await insertUser();
      const { session } = await db.transaction((trx) => auth.createSession(trx, user.id, options));
      const current = await hasCurrentAccess(
        { userId: user.id, sessionId: session.id, role: 'customer' },
        new AccessScopesReader(db),
        new AuthRepository(db),
        () => new Date(session.idleExpiresAt.getTime() + offset),
      );
      expect(current).toBe(expected);
    },
  );
});
