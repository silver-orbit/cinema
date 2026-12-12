import { randomUUID } from 'node:crypto';
import { ConflictException, type OtpEmailData } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { UsersRepository } from '@/modules/users';
// Direct import to avoid an auth ↔ users cycle through the users barrel.
import { UserEmailTakenException } from '@/modules/users/users.errors';
import { AccountBannedException, OtpInvalidException } from '../auth.errors';
import type { ClientInfo } from '../model/auth.model';
import type { AuthRepository } from '../model/auth.repository';
import type { AuthService, SignInResult } from './auth.service';
import type { OtpService } from './otp.service';
import { hashPassword } from './password';

export type AuthEmailTemplate = 'email-verification' | 'password-reset';

export type AuthEmailInput = {
  template: AuthEmailTemplate;
  to: string;
  data: OtpEmailData;
  idempotencyKey: string;
  requestId?: string;
};

/** Implemented by `NotificationClient` in `app.module.ts`. */
export type AuthMailer = {
  send(input: AuthEmailInput): Promise<unknown>;
};

export type AuthOtp = Pick<OtpService, 'issueCode' | 'verifyCode' | 'ttlMinutes'>;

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

// Lock order: user → identity → session, as in AuthService.
export class RegistrationService {
  constructor(
    private readonly db: Db,
    private readonly users: UsersRepository,
    private readonly repository: AuthRepository,
    private readonly auth: AuthService,
    private readonly otp: AuthOtp,
    private readonly mailer: AuthMailer,
  ) {}

  /**
   * Creates an unverified customer or refreshes an existing unverified account inside a
   * transaction, then issues the Redis OTP and sends the verification email after commit.
   */
  async register({ email, password, fullName, requestId }: RegisterInput): Promise<RegisterResult> {
    const existing = await this.users.findByEmail(email);
    if (existing && (existing.emailVerifiedAt !== null || existing.role !== 'customer')) {
      throw new UserEmailTakenException();
    }

    const secretHash = await hashPassword(password);

    const account = await this.db.transaction(async (trx) => {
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
        return { id: created.id, email: created.email, fullName: created.fullName };
      }

      const found = await users.findByEmail(email);
      const lockedUser = found && (await users.lockById(found.id));
      if (!lockedUser) throw new ConflictException();
      if (lockedUser.emailVerifiedAt !== null || lockedUser.role !== 'customer') {
        throw new UserEmailTakenException();
      }

      await users.updateProfile(lockedUser.id, { fullName });
      const lockedIdentity = await repo.lockPasswordIdentity(lockedUser.id);
      if (lockedIdentity) {
        await repo.updatePasswordHash(lockedIdentity.id, secretHash, new Date());
      } else {
        await repo.createPasswordIdentity(lockedUser.id, secretHash);
      }

      return { id: lockedUser.id, email: lockedUser.email, fullName };
    });

    await this.sendVerificationCode(account, requestId);
    return { email: account.email };
  }

  /**
   * Verifies the OTP before opening a Postgres transaction, then marks the email verified
   * and opens a non-remembered session in the same transaction.
   */
  async verifyEmail({ email, code, client }: VerifyEmailInput): Promise<SignInResult> {
    const user = await this.users.findByEmail(email);
    if (!user || user.emailVerifiedAt !== null) throw new OtpInvalidException();

    await this.otp.verifyCode({
      userId: user.id,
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

      await users.markEmailVerified(lockedUser.id, new Date());
      return this.auth.createSession(trx, lockedUser.id, { remember: false, client });
    });
  }

  /** Silently returns for unknown, already-verified, or banned accounts to avoid leaking state. */
  async resendVerification({ email, requestId }: ResendVerificationInput): Promise<void> {
    const user = await this.users.findByEmail(email);
    if (!user || user.emailVerifiedAt !== null || user.status === 'banned') return;

    await this.sendVerificationCode(
      { id: user.id, email: user.email, fullName: user.fullName },
      requestId,
    );
  }

  private async sendVerificationCode(
    account: { id: string; email: string; fullName: string },
    requestId?: string,
  ): Promise<void> {
    const code = await this.otp.issueCode({
      userId: account.id,
      purpose: 'email_verification',
    });

    await this.mailer.send({
      template: 'email-verification',
      to: account.email,
      data: { fullName: account.fullName, code, expiresInMinutes: this.otp.ttlMinutes },
      idempotencyKey: `email-verification:${account.id}:${randomUUID()}`,
      requestId,
    });
  }
}
