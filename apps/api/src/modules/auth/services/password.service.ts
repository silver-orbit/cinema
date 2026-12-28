import type { PasswordCredentials } from '@/modules/users';
import { UnauthorizedException } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import {
  CurrentPasswordInvalidException,
  OtpInvalidException,
  OtpResendTooSoonException,
  PasswordNotSetException,
  PasswordUnchangedException,
} from '../auth.errors';
import type { AuthRepository } from '../model/auth.repository';
import type { AuthUsers } from './auth.ports';
import type { AuthService } from './auth.service';
import { hashPassword, verifyPassword } from './password';
import type { AuthMailer, AuthOtp } from './registration.service';

export const PASSWORD_ACTIONS = ['change', 'set_via_email'] as const;
export type PasswordAction = (typeof PASSWORD_ACTIONS)[number];

export type PasswordOptionsResult = {
  action: PasswordAction;
};

export type ChangePasswordInput = {
  userId: string;
  sessionId: string;
  currentPassword: string;
  newPassword: string;
};

export type ForgotPasswordInput = {
  /** Lower case. */
  email: string;
  requestId?: string;
};

export type ResetPasswordInput = {
  /** Lower case. */
  email: string;
  code: string;
  newPassword: string;
};

// Lock order: user → identity → session, as in AuthService.
export class PasswordService implements PasswordCredentials {
  constructor(
    private readonly db: Db,
    private readonly users: AuthUsers,
    private readonly repository: AuthRepository,
    private readonly auth: AuthService,
    private readonly otp: AuthOtp,
    private readonly mailer: AuthMailer,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async getOptions(userId: string): Promise<PasswordOptionsResult> {
    const identity = await this.repository.findIdentity(userId, 'password');
    return { action: identity?.secretHash ? 'change' : 'set_via_email' };
  }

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

      await repo.updatePasswordHash(lockedIdentity.id, nextHash, this.clock());
      await this.auth.revokeSessions(trx, lockedUser.id, 'password_changed', {
        exceptSessionId: sessionId,
      });
    });
  }

  /** Silently returns for unknown, banned, or cooldown-throttled emails to avoid leaking state. */
  async forgotPassword({ email, requestId }: ForgotPasswordInput): Promise<void> {
    const user = await this.users.findByEmail(email);
    if (!user || user.status === 'banned') return;

    let code: string;
    try {
      code = await this.otp.issueCode({
        subject: user.id,
        purpose: 'password_reset',
        target: user.email,
      });
    } catch (error) {
      if (error instanceof OtpResendTooSoonException) return;
      throw error;
    }

    await this.mailer.send({
      template: 'password-reset',
      to: user.email,
      data: { fullName: user.fullName, code, expiresInMinutes: this.otp.ttlMinutes },
      idempotencyKey: `password-reset:${user.id}:${randomUUID()}`,
      requestId,
    });
  }

  /**
   * Verifies the reset OTP before hashing and taking Postgres locks, then sets or updates
   * the password identity, marks unverified emails as verified, and revokes all sessions.
   */
  async resetPassword({ email, code, newPassword }: ResetPasswordInput): Promise<void> {
    const user = await this.users.findByEmail(email);
    if (!user || user.status === 'banned') throw new OtpInvalidException();

    const emailAtIssue = await this.otp.verifyCode({
      subject: user.id,
      purpose: 'password_reset',
      code,
    });
    if (emailAtIssue !== email) throw new OtpInvalidException();

    const secretHash = await hashPassword(newPassword);

    await this.db.transaction(async (trx) => {
      const users = this.users.with(trx);
      const lockedUser = await users.lockById(user.id);
      if (!lockedUser || lockedUser.email !== email || lockedUser.status === 'banned') {
        throw new OtpInvalidException();
      }

      await this.setPasswordHash(trx, lockedUser.id, secretHash);

      if (lockedUser.emailVerifiedAt === null) {
        await users.markEmailVerified(lockedUser.id, this.clock());
      }

      await this.auth.revokeSessions(trx, lockedUser.id, 'password_reset');
    });
  }

  hashPassword(password: string): Promise<string> {
    return hashPassword(password);
  }

  /** The user row must be locked first. Does not revoke sessions. */
  async setPasswordHash(trx: Knex.Transaction, userId: string, secretHash: string): Promise<void> {
    const repo = this.repository.with(trx);
    const identity = await repo.lockPasswordIdentity(userId);
    if (identity) await repo.updatePasswordHash(identity.id, secretHash, this.clock());
    else await repo.createPasswordIdentity(userId, secretHash);
  }
}
