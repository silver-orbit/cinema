import { describe, expect, it } from 'vitest';
import * as createUsers from '@/db/migrations/20261129000000_create_users';
import * as addAuth from '@/db/migrations/20261206000000_add_auth';
import * as addGoogleLinked from '@/db/migrations/20261209000000_add_google_linked_revoked_reason';
import * as addRoleChanged from '@/db/migrations/20261213010000_add_role_changed_revoked_reason';
import { testDatabase } from '@test/support/database';
import { makeUserRow } from '@test/support/factories/users';

describe('migration add_role_changed_revoked_reason', () => {
  const { db, schema } = testDatabase();

  it('allows role_changed, and maps it back to logout_all', async () => {
    await db.raw('CREATE SCHEMA ??', [schema]);
    await db.transaction(createUsers.up);
    await db.transaction(addAuth.up);
    await db.transaction(addGoogleLinked.up);
    await db.transaction(addRoleChanged.up);
    const user = makeUserRow();
    await db('users').insert(user);
    const [{ id }] = await db('auth_sessions')
      .insert({
        user_id: user.id,
        remember: false,
        last_refreshed_at: new Date(),
        idle_expires_at: new Date(),
        absolute_expires_at: new Date(),
        revoked_at: new Date(),
        revoked_reason: 'role_changed',
      })
      .returning<{ id: string }[]>('id');

    await db.transaction(addRoleChanged.down);

    expect(await db('auth_sessions').where({ id }).first()).toHaveProperty(
      'revoked_reason',
      'logout_all',
    );
  });
});
