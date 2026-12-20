import type { Page } from '@repo/contracts';
// Type-only: no runtime import, so users does not depend on auth when the app starts.
import type { AuthProvider } from '@/modules/auth';
import type { ListUsersParams, User } from '../model/users.model';
import type { UsersRepository } from '../model/users.repository';
import { UserNotFoundException } from '../users.errors';
import type { SignInMethods } from './users.ports';

/** A user as admins see them. */
export type AdminUser = User & {
  /** Empty when the user has no way to sign in yet. */
  providers: AuthProvider[];
};

export class UsersService {
  constructor(
    private readonly users: UsersRepository,
    private readonly signInMethods: SignInMethods,
  ) {}

  async list(query: ListUsersParams): Promise<Page<AdminUser>> {
    const page = await this.users.list(query);
    // One call for the whole page.
    const providers = await this.signInMethods.providersOf(page.items.map(({ id }) => id));
    return {
      ...page,
      items: page.items.map((user) => ({ ...user, providers: providers.get(user.id) ?? [] })),
    };
  }

  async get(id: string): Promise<AdminUser> {
    const user = await this.users.findById(id);
    if (!user) throw new UserNotFoundException();
    return withProviders(user, this.signInMethods);
  }
}

export async function withProviders(user: User, methods: SignInMethods): Promise<AdminUser> {
  const providers = await methods.providersOf([user.id]);
  return { ...user, providers: providers.get(user.id) ?? [] };
}
