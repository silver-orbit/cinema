import { listUsersQuerySchema } from '@/modules/users/http/users.dto';
import type { UsersRepository } from '@/modules/users/model/users.repository';
import { UsersService } from '@/modules/users/services/users.service';
import { UserNotFoundException } from '@/modules/users/users.errors';
import { makeUser } from '@test/support/factories/users';
import { createFakeSignInMethods } from '@test/support/fakes/sign-in-methods';
import { createFakeUsersRepository } from '@test/support/fakes/users.repository';
import { describe, expect, it } from 'vitest';

const user = makeUser();
const googleOnly = makeUser();
const noIdentity = makeUser();
const unknownId = '00000000-0000-4000-8000-000000000099';
const repository = createFakeUsersRepository([user, googleOnly, noIdentity]);
// The service only uses the fake's list and findById methods.
const create = () => {
  const signInMethods = createFakeSignInMethods({
    [user.id]: ['google', 'password'],
    [googleOnly.id]: ['google'],
  });
  const service = new UsersService(repository as unknown as UsersRepository, signInMethods);
  return { service, signInMethods };
};

describe('UsersService with an in-memory repository', () => {
  it('returns a page of users with their providers, read in one call', async () => {
    const { service, signInMethods } = create();
    const query = listUsersQuerySchema.parse({ limit: '10' });

    await expect(service.list(query)).resolves.toEqual({
      items: [
        { ...user, providers: ['google', 'password'] },
        { ...googleOnly, providers: ['google'] },
        { ...noIdentity, providers: [] },
      ],
      page: 1,
      limit: 10,
      total: 3,
    });
    expect(signInMethods.calls).toEqual([[user.id, googleOnly.id, noIdentity.id]]);
  });

  it('returns a user with their providers', async () => {
    await expect(create().service.get(googleOnly.id)).resolves.toEqual({
      ...googleOnly,
      providers: ['google'],
    });
  });

  it('throws UserNotFoundException for an unknown id', async () => {
    await expect(create().service.get(unknownId)).rejects.toBeInstanceOf(UserNotFoundException);
  });
});
