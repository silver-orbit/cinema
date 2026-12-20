import { AccessTokenService } from '@/common/auth';
import { AuthRepository } from '@/modules/auth/model/auth.repository';
import { AuthService } from '@/modules/auth/services/auth.service';
import type { GoogleProfile } from '@/modules/auth/services/google-id-token.verifier';
import { GoogleSignInService } from '@/modules/auth/services/google-sign-in.service';
import { UsersRepository } from '@/modules/users/model/users.repository';
import { useTestDb } from '@test/support/database';
import { makeUserRow } from '@test/support/factories/users';
import { testConfig } from '@test/support/helpers';
import { describe, expect, it } from 'vitest';

type IdentityRow = { id: string; user_id: string; provider: string; subject: string | null };
type SessionRow = { id: string; user_id: string; revoked_reason: string | null };
type UserRow = {
  id: string;
  email: string;
  full_name: string;
  role: string;
  email_verified_at: Date | null;
};

const SUBJECT = 'google-sub-1';
const client = { userAgent: null, ipAddress: null };

describe('Google sign-in', () => {
  const { db } = useTestDb();
  const users = new UsersRepository(db);
  const repository = new AuthRepository(db);
  const tokens = new AccessTokenService(testConfig().auth.jwt);
  const auth = new AuthService(db, users, repository, tokens);

  function signIn(profile: Partial<GoogleProfile> & { email: string }) {
    const google = { subject: SUBJECT, name: 'Google Name', ...profile };
    const service = new GoogleSignInService(db, users, repository, auth, {
      verify: () => Promise.resolve(google),
    });
    return service.signIn({ credential: 'token', remember: false, client });
  }

  async function insertUser(overrides: Record<string, unknown> = {}) {
    const user = makeUserRow();
    await db('users').insert({ ...user, email_verified_at: new Date(), ...overrides });
    return user;
  }

  const identitiesOf = (userId: string) =>
    db<IdentityRow>('auth_identities').where({ user_id: userId }).orderBy('provider');

  it('creates a verified customer for a new email', async () => {
    const result = await signIn({ email: 'new@example.com' });

    const user = await db<UserRow>('users').where({ id: result.session.userId }).first();
    expect(user).toMatchObject({
      email: 'new@example.com',
      full_name: 'Google Name',
      role: 'customer',
    });
    expect(user?.email_verified_at).toBeInstanceOf(Date);
    expect(await identitiesOf(result.session.userId)).toMatchObject([
      { provider: 'google', subject: SUBJECT },
    ]);
  });

  it('names a new user after the email when Google has no name', async () => {
    const result = await signIn({ email: 'noname@example.com', name: null });

    const user = await db<UserRow>('users').where({ id: result.session.userId }).first();
    expect(user?.full_name).toBe('noname');
  });

  it('signs in the linked user even after the Google email changed', async () => {
    const first = await signIn({ email: 'old@example.com' });
    const second = await signIn({ email: 'changed@example.com' });

    expect(second.session.userId).toBe(first.session.userId);
    expect(await db('users').count({ n: '*' }).first()).toEqual({ n: '1' });
  });

  it('links a verified account and keeps its password', async () => {
    const user = await insertUser();
    await db('auth_identities').insert({
      user_id: user.id,
      provider: 'password',
      subject: user.id,
      secret_hash: 'x',
    });
    const before = await db.transaction((trx) =>
      auth.createSession(trx, user.id, { remember: false, client }),
    );

    const result = await signIn({ email: user.email });

    expect(result.session.userId).toBe(user.id);
    expect((await identitiesOf(user.id)).map(({ provider }) => provider)).toEqual([
      'google',
      'password',
    ]);
    const old = await db<SessionRow>('auth_sessions').where({ id: before.session.id }).first();
    expect(old?.revoked_reason).toBeNull();
  });

  it('takes over an unverified account: drops its password and sessions', async () => {
    const user = await insertUser({ email_verified_at: null });
    await db('auth_identities').insert({
      user_id: user.id,
      provider: 'password',
      subject: user.id,
      secret_hash: 'x',
    });
    // Login refuses unverified accounts, so insert the session directly.
    const [squatter] = await db('auth_sessions')
      .insert({
        user_id: user.id,
        remember: false,
        last_refreshed_at: new Date(),
        idle_expires_at: new Date(Date.now() + 60_000),
        absolute_expires_at: new Date(Date.now() + 60_000),
      })
      .returning<SessionRow[]>('*');

    const result = await signIn({ email: user.email });

    expect(result.session.userId).toBe(user.id);
    expect(await identitiesOf(user.id)).toMatchObject([{ provider: 'google', subject: SUBJECT }]);
    const revoked = await db<SessionRow>('auth_sessions').where({ id: squatter!.id }).first();
    expect(revoked?.revoked_reason).toBe('google_linked');
    const row = await db<UserRow>('users').where({ id: user.id }).first();
    expect(row?.email_verified_at).toBeInstanceOf(Date);
  });

  it('refuses a banned account without linking it', async () => {
    const user = await insertUser({ status: 'banned' });

    await expect(signIn({ email: user.email })).rejects.toMatchObject({
      code: 'AUTH.ACCOUNT_BANNED',
    });
    expect(await identitiesOf(user.id)).toEqual([]);
  });

  it('refuses a banned user who signs in with a linked Google account', async () => {
    const { session } = await signIn({ email: 'later-banned@example.com' });
    await db('users').where({ id: session.userId }).update({ status: 'banned' });

    await expect(signIn({ email: 'later-banned@example.com' })).rejects.toMatchObject({
      code: 'AUTH.ACCOUNT_BANNED',
    });
  });

  it('refuses a second Google account for a user who already has one', async () => {
    const user = await insertUser();
    await signIn({ email: user.email });

    await expect(signIn({ email: user.email, subject: 'google-sub-2' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });
});
