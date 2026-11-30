import { UserNotFoundException } from './users.errors';
import type { UsersRepository } from './users.repository';
import type { ListUsersQuery } from './users.schemas';

export function createUsersService(repository: UsersRepository) {
  return {
    list(query: ListUsersQuery) {
      return repository.list(query);
    },

    async get(id: string) {
      const user = await repository.findById(id);
      if (!user) throw new UserNotFoundException();
      return user;
    },
  };
}

export type UsersService = ReturnType<typeof createUsersService>;
