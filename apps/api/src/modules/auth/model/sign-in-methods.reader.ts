import type { Db } from '@repo/backend/database';
import type { SignInMethods } from '@/modules/users';
import type { AuthProvider } from './auth.model';

type IdentityProviderRow = { user_id: string; provider: AuthProvider };

/** Implements the users module's `SignInMethods` port over `auth_identities`. */
export class SignInMethodsReader implements SignInMethods {
  constructor(private readonly db: Db) {}

  async providersOf(userIds: string[]): Promise<Map<string, AuthProvider[]>> {
    const providers = new Map<string, AuthProvider[]>();
    if (userIds.length === 0) return providers;

    const rows = await this.db<IdentityProviderRow>('auth_identities')
      .whereIn('user_id', userIds)
      .orderBy(['user_id', 'provider'])
      .select<IdentityProviderRow[]>('user_id', 'provider');

    for (const row of rows) {
      const list = providers.get(row.user_id) ?? [];
      list.push(row.provider);
      providers.set(row.user_id, list);
    }
    return providers;
  }
}
