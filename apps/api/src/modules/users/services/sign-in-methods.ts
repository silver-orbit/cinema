// Type-only: no runtime import, so users does not depend on auth when the app starts.
import type { AuthProvider } from '@/modules/auth';

/** Sign-in methods of users, owned by the auth module. */
export interface SignInMethods {
  /** Providers per user id; users without any identity are missing from the map. */
  providersOf(userIds: string[]): Promise<Map<string, AuthProvider[]>>;
}
