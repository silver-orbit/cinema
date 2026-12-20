import type { AuthContext } from '@/common/auth';
import type { Role } from '@repo/contracts';
import type { AuthRepository } from '../model/auth.repository';

export type UserScope = { role: Role; cinemaId: string | null };
export interface AccessScopes {
  byIds(ids: readonly string[]): Promise<Map<string, UserScope>>;
}

export async function hasCurrentAccess(
  auth: AuthContext,
  users: AccessScopes,
  sessions: Pick<AuthRepository, 'hasActiveSession'>,
  clock: () => Date,
): Promise<boolean> {
  const [scopes, active] = await Promise.all([
    users.byIds([auth.userId]),
    sessions.hasActiveSession(auth.userId, auth.sessionId, clock()),
  ]);
  const user = scopes.get(auth.userId);
  return active && user?.role === auth.role && user.cinemaId === (auth.cinemaId ?? null);
}
