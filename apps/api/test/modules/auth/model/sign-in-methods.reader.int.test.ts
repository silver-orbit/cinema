import { SignInMethodsReader } from '@/modules/auth/model/sign-in-methods.reader';
import { useTestDb } from '@test/support/database';
import { makeUserRow } from '@test/support/factories/users';
import { describe, expect, it } from 'vitest';

describe('SignInMethodsReader', () => {
  const ctx = useTestDb();

  it('lists the providers of several users in one call', async () => {
    const both = makeUserRow();
    const none = makeUserRow();
    await ctx.db('users').insert([both, none]);
    await ctx.db('auth_identities').insert([
      { user_id: both.id, provider: 'password', subject: both.id, secret_hash: '$2b$12$x' },
      { user_id: both.id, provider: 'google', subject: 'google-sub-1' },
    ]);

    const providers = await new SignInMethodsReader(ctx.db).providersOf([both.id, none.id]);

    expect(providers.get(both.id)).toEqual(['google', 'password']);
    expect(providers.has(none.id)).toBe(false);
  });

  it('returns an empty map for no users', async () => {
    await expect(new SignInMethodsReader(ctx.db).providersOf([])).resolves.toEqual(new Map());
  });
});
