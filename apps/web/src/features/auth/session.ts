import type { User } from '@/api/generated/model';

export type SessionStatus = 'loading' | 'authenticated' | 'unauthenticated';

export type SessionUser = Pick<User, 'id' | 'email' | 'fullName' | 'role'>;

// Stub contract: #59 replaces this implementation while keeping the same API.
export function useSession(): { user: SessionUser | null; status: SessionStatus } {
  return { user: null, status: 'unauthenticated' };
}

export async function signOut(): Promise<void> {
  // Stub: no-op until #59 implements the session module.
}
