import { UnauthorizedException } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { PasswordCredentials, UsersRepository } from '@/modules/users';
import {
  CurrentPasswordInvalidException,
  PasswordNotSetException,
  PasswordUnchangedException,
} from '../auth.errors';
import type { AuthRepository } from '../model/auth.repository';
import type { AuthService } from './auth.service';
import { hashPassword, verifyPassword } from './password';

export type ChangePasswordInput = {
  userId: string;
  sessionId: string;
  currentPassword: string;
  newPassword: string;
};

// Lock order: user → identity → session, as in AuthService.
export class PasswordService implements PasswordCredentials {
  constructor(
    private readonly db: Db,
    private readonly users: UsersRepository,
    private readonly repository: AuthRepository,
    private readonly auth: AuthService,
  ) {}

  /**
   * Runs bcrypt before taking locks, re-checks the password identity inside the transaction,
   * updates the hash, and revokes every other active session.
   */
  async changePassword({
    userId,
    sessionId,
    currentPassword,
    newPassword,
  }: ChangePasswordInput): Promise<void> {
    const identity = await this.repository.findIdentity(userId, 'password');
    if (!identity?.secretHash) throw new PasswordNotSetException();

    const valid = await verifyPassword(currentPassword, identity.secretHash);
    if (!valid) throw new CurrentPasswordInvalidException();
    if (newPassword === currentPassword) throw new PasswordUnchangedException();

    const nextHash = await hashPassword(newPassword);

    await this.db.transaction(async (trx) => {
      const lockedUser = await this.users.with(trx).lockById(userId);
      if (!lockedUser) throw new UnauthorizedException();

      const repo = this.repository.with(trx);
      const lockedIdentity = await repo.lockPasswordIdentity(lockedUser.id);
      if (!lockedIdentity?.secretHash) throw new PasswordNotSetException();
      if (lockedIdentity.id !== identity.id || lockedIdentity.secretHash !== identity.secretHash) {
        throw new CurrentPasswordInvalidException();
      }

      await repo.updatePasswordHash(lockedIdentity.id, nextHash, new Date());
      await this.auth.revokeSessions(trx, lockedUser.id, 'password_changed', {
        exceptSessionId: sessionId,
      });
    });
  }

  hashPassword(password: string): Promise<string> {
    return hashPassword(password);
  }

  /** The user row must be locked first. Does not revoke sessions. */
  async setPasswordHash(trx: Knex.Transaction, userId: string, secretHash: string): Promise<void> {
    const repo = this.repository.with(trx);
    const identity = await repo.lockPasswordIdentity(userId);
    if (identity) await repo.updatePasswordHash(identity.id, secretHash, new Date());
    else await repo.createPasswordIdentity(userId, secretHash);
  }
}
