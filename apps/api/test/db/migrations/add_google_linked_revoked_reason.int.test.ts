import { describe, expect, it } from 'vitest';
import * as createUsers from '@/db/migrations/20261129000000_create_users';
import * as addAuth from '@/db/migrations/20261206000000_add_auth';
import * as addGoogleLinked from '@/db/migrations/20261209000000_add_google_linked_revoked_reason';
import { testDatabase } from '@test/support/database';
import { makeUserRow } from '@test/support/factories/users';

describe('migration add_google_linked_revoked_reason', () => {
  const { db, schema } = testDatabase();

  it('allows google_linked, and maps it back to password_reset', async () => {
    await db.raw('CREATE SCHEMA ??', [schema]);
    await db.transaction(createUsers.up);
    await db.transaction(addAuth.up);
    const user = makeUserRow();
    await db('users').insert(user);
    const session = {
      user_id: user.id,
      remember: false,
      last_refreshed_at: new Date(),
      idle_expires_at: new Date(),
      absolute_expires_at: new Date(),
      revoked_at: new Date(),
    };
    await expect(
      db('auth_sessions').insert({ ...session, revoked_reason: 'google_linked' }),
    ).rejects.toThrow(/auth_sessions_revoked_reason_check/);

    await db.transaction(addGoogleLinked.up);
    const [{ id }] = await db('auth_sessions')
      .insert({ ...session, revoked_reason: 'google_linked' })
      .returning<{ id: string }[]>('id');

    await db.transaction(addGoogleLinked.down);

    expect(await db('auth_sessions').where({ id }).first()).toHaveProperty(
      'revoked_reason',
      'password_reset',
    );
  });
});
