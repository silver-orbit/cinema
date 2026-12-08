import { UnauthorizedException } from '@repo/backend';
import type { Profile, ProfileChanges } from '../model/users.model';
import type { UsersRepository } from '../model/users.repository';

/** The signed-in user's own profile. */
export class ProfileService {
  constructor(private readonly users: UsersRepository) {}

  async get(userId: string): Promise<Profile> {
    const [user, hasPassword] = await Promise.all([
      this.users.findById(userId),
      this.users.hasPassword(userId),
    ]);
    // Users are never deleted, so a valid token without a user is treated as a bad token.
    if (!user) throw new UnauthorizedException();
    return { ...user, hasPassword };
  }

  async update(userId: string, changes: ProfileChanges): Promise<Profile> {
    const user = await this.users.updateProfile(userId, changes);
    if (!user) throw new UnauthorizedException();
    return { ...user, hasPassword: await this.users.hasPassword(userId) };
  }
}
