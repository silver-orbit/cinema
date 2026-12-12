import type { Db } from '@repo/backend/database';
import type { UsersRepository } from '@/modules/users';
import { CannotRevokeCurrentSessionException, SessionNotFoundException } from '../auth.errors';
import type { AuthSession } from '../model/auth.model';
import type { AuthRepository } from '../model/auth.repository';
import { isSessionActive } from './auth.policy';

export type RevokeSessionInput = {
  userId: string;
  sessionId: string;
  currentSessionId: string;
};

// Lock order: user → session, as in AuthService.
export class SessionsService {
  constructor(
    private readonly db: Db,
    private readonly users: UsersRepository,
    private readonly repository: AuthRepository,
  ) {}

  /** Returns active sessions of the caller, newest refresh first. */
  async list(userId: string): Promise<AuthSession[]> {
    return this.repository.listActiveSessions(userId, new Date(), 'desc');
  }

  /** Revokes one active session belonging to the caller (never the current session). */
  async revoke({ userId, sessionId, currentSessionId }: RevokeSessionInput): Promise<void> {
    if (sessionId === currentSessionId) throw new CannotRevokeCurrentSessionException();

    await this.db.transaction(async (trx) => {
      const user = await this.users.with(trx).lockById(userId);
      if (!user) throw new SessionNotFoundException();

      const auth = this.repository.with(trx);
      const session = await auth.lockSession(sessionId);
      const now = new Date();
      if (!session || session.userId !== user.id || !isSessionActive(session, now)) {
        throw new SessionNotFoundException();
      }

      await auth.revokeSessionsByIds([session.id], 'session_deleted', now);
    });
  }
}
