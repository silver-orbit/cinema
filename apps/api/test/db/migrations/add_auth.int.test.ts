import { describe, expect, it } from 'vitest';
import * as createUsers from '@/db/migrations/20261129000000_create_users';
import * as addAuth from '@/db/migrations/20261206000000_add_auth';
import { testDatabase } from '@test/support/database';
import { makeUserRow } from '@test/support/factories/users';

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
