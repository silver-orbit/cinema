import {
  ConflictException,
  ServiceUnavailableException,
  type SendEmailBody,
  type SendEmailDto,
} from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { createHash, randomUUID } from 'node:crypto';
import type { AuthUsers } from './auth.ports';
// Direct import to avoid an auth ↔ users cycle through the users barrel.
import { UserEmailTakenException } from '@/modules/users/users.errors';
import { AccountBannedException, OtpInvalidException } from '../auth.errors';
import type { ClientInfo } from '../model/auth.model';
import type { AuthRepository } from '../model/auth.repository';
import type { AuthService, SignInResult } from './auth.service';
import type { OtpService } from './otp.service';
import { hashPassword } from './password';

export type AuthEmailTemplate = 'email-verification' | 'password-reset';

export type AuthEmailInput = Extract<SendEmailBody, { template: AuthEmailTemplate }> & {
  requestId?: string;
};

/** Implemented by `NotificationClient` in `app.module.ts`. */
export type AuthMailer = {
  send(input: AuthEmailInput): Promise<SendEmailDto | undefined>;
};

export type AuthOtp = Pick<OtpService, 'issueCode' | 'verifyCode' | 'holdCooldown' | 'ttlMinutes'>;

export type RegisterInput = {
  /** Lower case. */
  email: string;
  password: string;
  fullName: string;
  requestId?: string;
};

export type RegisterResult = {
  email: string;
};

export type VerifyEmailInput = {
  /** Lower case. */
  email: string;
  code: string;
  client: ClientInfo;
};

export type ResendVerificationInput = {
  /** Lower case. */
  email: string;
  requestId?: string;
};

function passwordVersion(secretHash: string): string {
  return createHash('sha256').update(secretHash).digest('hex');
}

// Lock order: user → identity → session, as in AuthService.
export class RegistrationService {
  constructor(
    private readonly db: Db,
    private readonly users: AuthUsers,
    private readonly repository: AuthRepository,
    private readonly auth: AuthService,
    private readonly otp: AuthOtp,
    private readonly mailer: AuthMailer,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async register({ email, password, fullName, requestId }: RegisterInput): Promise<RegisterResult> {
    const existing = await this.users.findByEmail(email);
    if (existing && (existing.emailVerifiedAt !== null || existing.role !== 'customer')) {
      throw new UserEmailTakenException();
    }

    const secretHash = await hashPassword(password);

    const { account, reservedCode } = await this.db.transaction(async (trx) => {
      const users = this.users.with(trx);
      const repo = this.repository.with(trx);

      const created = await users.createIfEmailFree({
        email,
        fullName,
        role: 'customer',
        emailVerifiedAt: null,
      });
      if (created) {
        await repo.createPasswordIdentity(created.id, secretHash);
        return { account: created, reservedCode: undefined };
      }

      const found = await users.findByEmail(email);
      const lockedUser = found && (await users.lockById(found.id));
      if (!lockedUser) throw new ConflictException();
      if (lockedUser.emailVerifiedAt !== null || lockedUser.role !== 'customer') {
        throw new UserEmailTakenException();
      }

      // Reserve the OTP under the user lock so a cooldown rejection leaves the account intact.
      const code = await this.issueVerificationCode(lockedUser.id, secretHash);
      await users.updateProfile(lockedUser.id, { fullName });
      const lockedIdentity = await repo.lockPasswordIdentity(lockedUser.id);
      if (lockedIdentity) {
        await repo.updatePasswordHash(lockedIdentity.id, secretHash, this.clock());
      } else {
        await repo.createPasswordIdentity(lockedUser.id, secretHash);
      }

      return { account: { ...lockedUser, fullName }, reservedCode: code };
    });

    const code = reservedCode ?? (await this.issueVerificationCode(account.id, secretHash));
    const accepted = await this.sendVerificationEmail(account, code, requestId);
    if (!accepted) throw new ServiceUnavailableException();

    return { email: account.email };
  }

  /**
   * Verifies the OTP before opening a Postgres transaction, then marks the email verified
   * and opens a non-remembered session in the same transaction.
   */
  async verifyEmail({ email, code, client }: VerifyEmailInput): Promise<SignInResult> {
    const user = await this.users.findByEmail(email);
    if (!user || user.emailVerifiedAt !== null) throw new OtpInvalidException();

    const otpVersion = await this.otp.verifyCode({
      subject: user.id,
      purpose: 'email_verification',
      code,
    });

    return this.db.transaction(async (trx) => {
      const users = this.users.with(trx);
      const lockedUser = await users.lockById(user.id);
      if (!lockedUser || lockedUser.email !== email || lockedUser.emailVerifiedAt !== null) {
        throw new OtpInvalidException();
      }
      if (lockedUser.status === 'banned') throw new AccountBannedException();

      const identity = await this.repository.with(trx).lockPasswordIdentity(lockedUser.id);
      if (!identity?.secretHash || otpVersion !== passwordVersion(identity.secretHash)) {
        throw new OtpInvalidException();
      }

      await users.markEmailVerified(lockedUser.id, this.clock());
      return this.auth.createSession(trx, lockedUser.id, { remember: false, client });
    });
  }

  /** Silently returns for unknown, already-verified, or banned accounts to avoid leaking state. */
  async resendVerification({ email, requestId }: ResendVerificationInput): Promise<void> {
    const user = await this.users.findByEmail(email);
    if (!user || user.emailVerifiedAt !== null || user.status === 'banned') return;

    const verification = await this.db.transaction(async (trx) => {
      const account = await this.users.with(trx).lockById(user.id);
      if (
        !account ||
        account.email !== email ||
        account.emailVerifiedAt !== null ||
        account.status === 'banned'
      ) {
        return;
      }
      const identity = await this.repository.with(trx).lockPasswordIdentity(account.id);
      if (!identity?.secretHash) return;
      const code = await this.issueVerificationCode(account.id, identity.secretHash);
      return { account, code };
    });

    if (verification) {
      await this.sendVerificationEmail(verification.account, verification.code, requestId);
    }
  }

  private issueVerificationCode(userId: string, secretHash: string): Promise<string> {
    return this.otp.issueCode({
      subject: userId,
      purpose: 'email_verification',
      target: passwordVersion(secretHash),
    });
  }

  private sendVerificationEmail(
    account: { id: string; email: string; fullName: string },
    code: string,
    requestId?: string,
  ): Promise<SendEmailDto | undefined> {
    return this.mailer.send({
      template: 'email-verification',
      to: account.email,
      data: { fullName: account.fullName, code, expiresInMinutes: this.otp.ttlMinutes },
      idempotencyKey: `email-verification:${account.id}:${randomUUID()}`,
      requestId,
    });
  }
}
