import { UnauthorizedException } from '@repo/backend';
import type { UpdateProfileParams, User } from '../model/users.model';
import type { UsersRepository } from '../model/users.repository';
import type { SignInMethods } from './sign-in-methods';

/** A user as they see themselves on `/me`. */
export type Profile = User & {
  /** False for users who only sign in with Google. */
  hasPassword: boolean;
};

/** The signed-in user's own profile. */
export class ProfileService {
  constructor(
    private readonly users: UsersRepository,
    private readonly signInMethods: SignInMethods,
  ) {}

  async get(userId: string): Promise<Profile> {
    const [user, hasPassword] = await Promise.all([
      this.users.findById(userId),
      this.hasPassword(userId),
    ]);
    // Users are never deleted, so a valid token without a user is treated as a bad token.
    if (!user) throw new UnauthorizedException();
    return { ...user, hasPassword };
  }

  async update(userId: string, params: UpdateProfileParams): Promise<Profile> {
    const user = await this.users.updateProfile(userId, params);
    if (!user) throw new UnauthorizedException();
    return { ...user, hasPassword: await this.hasPassword(userId) };
  }

  private async hasPassword(userId: string): Promise<boolean> {
    const providers = await this.signInMethods.providersOf([userId]);
    return providers.get(userId)?.includes('password') ?? false;
  }
}
