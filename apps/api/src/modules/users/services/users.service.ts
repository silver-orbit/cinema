import type { Page } from '@repo/contracts';
import { UserNotFoundException } from '../users.errors';
import type { ListUsersParams, User } from '../model/users.model';
import type { UsersRepository } from '../model/users.repository';

export class UsersService {
  constructor(private readonly users: UsersRepository) {}

  list(query: ListUsersParams): Promise<Page<User>> {
    return this.users.list(query);
  }

  async get(id: string): Promise<User> {
    const user = await this.users.findById(id);
    if (!user) throw new UserNotFoundException();
    return user;
  }
}
