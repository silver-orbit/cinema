import { describe, expect, it } from 'vitest';
import * as createUsers from '@/db/migrations/20261129000000_create_users';
import * as addAuth from '@/db/migrations/20261206000000_add_auth';
import * as addGoogleLinked from '@/db/migrations/20261209000000_add_google_linked_revoked_reason';
import * as addRoleChanged from '@/db/migrations/20261213010000_add_role_changed_revoked_reason';
import { testDatabase } from './database';
import { makeUserRow } from './factories/users';

// Upgrades a database that ran Sprint 0 only, with data in it.
describe('migration add_auth', () => {
  const { db, schema } = testDatabase();

  it('moves passwords to auth_identities and locked users to banned, and back', async () => {
    await db.raw('CREATE SCHEMA ??', [schema]);
    await db.transaction(createUsers.up);
    const user = makeUserRow({ email: 'An@Example.com', full_name: 'An' });
    await db('users').insert({ ...user, password_hash: 'hash', status: 'locked' });

    await db.transaction(addAuth.up);

    expect(await db('users').where({ id: user.id }).first()).toMatchObject({
      email: 'an@example.com',
      status: 'banned',
      date_of_birth: null,
    });
    expect(await db('users').columnInfo()).not.toHaveProperty('password_hash');
    expect(await db('auth_identities').where({ user_id: user.id })).toMatchObject([
      { provider: 'password', subject: user.id, secret_hash: 'hash' },
    ]);

    await db('users').where({ id: user.id }).update({ date_of_birth: '2000-02-29' });
    expect(await db('users').where({ id: user.id }).first()).toHaveProperty(
      'date_of_birth',
      '2000-02-29',
    );

    await db.transaction(addAuth.down);

    expect(await db('users').where({ id: user.id }).first()).toMatchObject({
      password_hash: 'hash',
      status: 'locked',
    });
  });
});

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
