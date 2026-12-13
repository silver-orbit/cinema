import { UnauthorizedException } from '@repo/backend';
import type { UpdateProfileParams, User } from '../model/users.model';
import type { UsersRepository } from '../model/users.repository';

/** The signed-in user's own profile. */
export class ProfileService {
  constructor(private readonly users: UsersRepository) {}

  async get(userId: string): Promise<User> {
    const user = await this.users.findById(userId);
    // Users are never deleted, so a valid token without a user is treated as a bad token.
    if (!user) throw new UnauthorizedException();
    return user;
  }

  async update(userId: string, params: UpdateProfileParams): Promise<User> {
    const user = await this.users.updateProfile(userId, params);
    if (!user) throw new UnauthorizedException();
    return user;
  }
}
