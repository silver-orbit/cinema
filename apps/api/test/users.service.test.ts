import { describe, expect, it } from 'vitest';
import type { UsersRepository } from '@/modules/users';
import { listUsersQuerySchema } from '@/modules/users/http/users.dto';
import { UsersService } from '@/modules/users/services/users.service';
import { UserNotFoundException } from '@/modules/users/users.errors';
import { createFakeUsersRepository } from './fakes/users.repository';
import { makeUser } from './factories/users';

const user = makeUser();
const unknownId = '00000000-0000-4000-8000-000000000099';
const repository = createFakeUsersRepository([user]);
// The service only uses the fake's list and findById methods.
const service = new UsersService(repository as unknown as UsersRepository);

describe('UsersService with an in-memory repository', () => {
  it('returns a page of users', async () => {
    const query = listUsersQuerySchema.parse({ limit: '10' });

    await expect(service.list(query)).resolves.toEqual({
      items: [user],
      page: 1,
      limit: 10,
      total: 1,
    });
  });

  it('throws UserNotFoundException for an unknown id', async () => {
    await expect(service.get(unknownId)).rejects.toBeInstanceOf(UserNotFoundException);
  });
});
