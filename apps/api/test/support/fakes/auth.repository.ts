import type { AuthSession } from '@/modules/auth/model/auth.model';
import type { AuthRepository } from '@/modules/auth/model/auth.repository';
import { isSessionActive } from '@/modules/auth/services/auth.policy';

export type FakeAuthRepository = Pick<
  AuthRepository,
  'with' | 'listActiveSessions' | 'lockSession' | 'revokeSessionsByIds'
> & {
  getSession(id: string): AuthSession | undefined;
};

export function createFakeAuthRepository(
  initialSessions: readonly AuthSession[] = [],
): FakeAuthRepository {
  const sessions = initialSessions.map((session) => ({ ...session }));

  const repo: FakeAuthRepository = {
    with() {
      return repo as unknown as AuthRepository;
    },

    async listActiveSessions(userId, now, order = 'asc') {
      const direction = order === 'asc' ? 1 : -1;
      return sessions
        .filter((session) => session.userId === userId && isSessionActive(session, now))
        .sort((a, b) => {
          const timeDiff = a.lastRefreshedAt.getTime() - b.lastRefreshedAt.getTime();
          if (timeDiff !== 0) return timeDiff * direction;
          return a.id.localeCompare(b.id) * direction;
        })
        .map((session) => ({ ...session }));
    },

    async lockSession(id) {
      const found = sessions.find((session) => session.id === id);
      return found && { ...found };
    },

    async revokeSessionsByIds(ids, reason, at) {
      const targetIds = new Set(ids);
      for (const session of sessions) {
        if (targetIds.has(session.id) && session.revokedAt === null) {
          session.revokedAt = at;
          session.revokedReason = reason;
        }
      }
    },

    getSession(id) {
      const found = sessions.find((session) => session.id === id);
      return found && { ...found };
    },
  };

  return repo;
}
