import type { Db } from '@repo/backend/database';
import { CannotRevokeCurrentSessionException, SessionNotFoundException } from '../auth.errors';
import type { AuthSession } from '../model/auth.model';
import type { AuthRepository } from '../model/auth.repository';
import { isSessionActive } from './auth.policy';
import type { AuthUsers } from './auth.ports';

export type RevokeSessionInput = {
  userId: string;
  sessionId: string;
  currentSessionId: string;
};

// Lock order: user → session, as in AuthService.
export class SessionsService {
  constructor(
    private readonly db: Db,
    private readonly users: AuthUsers,
    private readonly repository: AuthRepository,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /** Returns active sessions of the caller, newest refresh first. */
  async list(userId: string): Promise<AuthSession[]> {
    return this.repository.listActiveSessions(userId, this.clock(), 'desc');
  }

  /** Revokes one active session belonging to the caller (never the current session). */
  async revoke({ userId, sessionId, currentSessionId }: RevokeSessionInput): Promise<void> {
    if (sessionId === currentSessionId) throw new CannotRevokeCurrentSessionException();

    await this.db.transaction(async (trx) => {
      const user = await this.users.with(trx).lockById(userId);
      if (!user) throw new SessionNotFoundException();

      const auth = this.repository.with(trx);
      const session = await auth.lockSession(sessionId);
      const now = this.clock();
      if (!session || session.userId !== user.id || !isSessionActive(session, now)) {
        throw new SessionNotFoundException();
      }

      await auth.revokeSessionsByIds([session.id], 'session_deleted', now);
    });
  }
}
