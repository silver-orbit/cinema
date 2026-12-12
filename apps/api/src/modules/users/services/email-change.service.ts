import { randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
  type OtpEmailData,
  type SendEmailDto,
} from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { Role } from '@repo/contracts';
import type { OtpService } from '@/modules/auth';
// Direct import to avoid loading the auth route group from the users module.
import { OtpInvalidException } from '@/modules/auth/auth.errors';
import type { UsersRepository } from '../model/users.repository';
import { UserEmailTakenException, UserEmailUnchangedException } from '../users.errors';
import type { Profile } from './profile.service';
import type { SignInMethods } from './sign-in-methods';

export type EmailChangeEmailInput = {
  template: 'email-change';
  to: string;
  data: OtpEmailData;
  idempotencyKey: string;
  requestId?: string;
};

/** Implemented by `NotificationClient` in `app.module.ts`. */
export type EmailChangeMailer = {
  send(input: EmailChangeEmailInput): Promise<SendEmailDto | undefined>;
};

export type EmailChangeOtp = Pick<OtpService, 'issueCode' | 'verifyCode' | 'ttlMinutes'>;

export type RequestEmailChangeInput = {
  userId: string;
  role: Role;
  /** Lower case. */
  newEmail: string;
  requestId?: string;
};

export type ConfirmEmailChangeInput = {
  userId: string;
  role: Role;
  code: string;
};

const PG_UNIQUE_VIOLATION = '23505';

export class EmailChangeService {
  constructor(
    private readonly db: Db,
    private readonly users: UsersRepository,
    private readonly signInMethods: SignInMethods,
    private readonly otp: EmailChangeOtp,
    private readonly mailer: EmailChangeMailer,
  ) {}

  async requestChange({
    userId,
    role,
    newEmail,
    requestId,
  }: RequestEmailChangeInput): Promise<void> {
    assertCustomer(role);

    const user = await this.users.findById(userId);
    if (!user) throw new UnauthorizedException();
    assertCustomer(user.role);

    if (newEmail === user.email) throw new UserEmailUnchangedException();

    // Do not check whether `newEmail` belongs to another account here, to avoid leaking accounts.
    const code = await this.otp.issueCode({
      userId: user.id,
      purpose: 'email_change',
      target: newEmail,
    });

    const accepted = await this.mailer.send({
      template: 'email-change',
      to: newEmail,
      data: { fullName: user.fullName, code, expiresInMinutes: this.otp.ttlMinutes },
      idempotencyKey: `email-change:${user.id}:${randomUUID()}`,
      requestId,
    });
    if (!accepted) throw new ServiceUnavailableException();
  }

  async confirmChange({ userId, role, code }: ConfirmEmailChangeInput): Promise<Profile> {
    assertCustomer(role);

    // Verify OTP outside the Postgres transaction.
    const newEmail = await this.otp.verifyCode({
      userId,
      purpose: 'email_change',
      code,
    });
    if (!newEmail) throw new OtpInvalidException();

    const updated = await this.db.transaction(async (trx) => {
      const users = this.users.with(trx);
      const user = await users.lockById(userId);
      if (!user) throw new UnauthorizedException();
      assertCustomer(user.role);

      if (user.email === newEmail) return user;

      const existing = await users.findByEmail(newEmail);
      if (existing && existing.id !== user.id) throw new UserEmailTakenException();

      try {
        const saved = await users.updateEmail(user.id, newEmail);
        if (!saved) throw new UnauthorizedException();
        return saved;
      } catch (err) {
        if (isUniqueViolation(err)) throw new UserEmailTakenException({ cause: err });
        throw err;
      }
    });

    const providers = await this.signInMethods.providersOf([updated.id]);
    return {
      ...updated,
      hasPassword: providers.get(updated.id)?.includes('password') ?? false,
    };
  }
}

function assertCustomer(role: Role): void {
  if (role !== 'customer') {
    throw new ForbiddenException({ message: 'Only customers can change their own email' });
  }
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === PG_UNIQUE_VIOLATION
  );
}
