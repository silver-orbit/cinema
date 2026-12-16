import type { AuthProvider } from '@/modules/auth';
import type { SignInMethods } from '@/modules/users';

/** Providers per user id, as the auth module would report them. */
export function createFakeSignInMethods(
  byUser: Record<string, AuthProvider[]> = {},
): SignInMethods & { calls: string[][] } {
  const calls: string[][] = [];
  return {
    calls,
    async providersOf(userIds) {
      calls.push(userIds);
      return new Map(
        userIds.filter((id) => byUser[id]).map((id) => [id, byUser[id] as AuthProvider[]]),
      );
    },
  };
}
