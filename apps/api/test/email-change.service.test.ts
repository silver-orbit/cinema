import { ForbiddenException, UnauthorizedException } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { Role } from '@repo/contracts';
import type { Knex } from 'knex';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OTP_CODE_PATTERN, OTP_TTL_MINUTES, OtpService } from '@/modules/auth';
import {
  OtpAttemptsExceededException,
  OtpInvalidException,
  OtpResendTooSoonException,
} from '@/modules/auth/auth.errors';
import type { UsersRepository } from '@/modules/users';
import {
  EmailChangeService,
  type EmailChangeEmailInput,
} from '@/modules/users/services/email-change.service';
import { UserEmailTakenException, UserEmailUnchangedException } from '@/modules/users/users.errors';
import { makeUser } from './factories/users';
import { createFakeOtpStore } from './fakes/otp.store';
import { createFakeSignInMethods } from './fakes/sign-in-methods';
import { createFakeUsersRepository } from './fakes/users.repository';
import { TEST_OTP_SECRET } from './helpers';

const fakeDb = {
  transaction: <T>(fn: (trx: Knex.Transaction) => Promise<T>) => fn({} as Knex.Transaction),
} as unknown as Db;

const VERIFIED_AT = new Date('2026-12-01T08:00:00.000Z');
const NOW = new Date('2026-12-10T10:00:00.000Z');

describe('EmailChangeService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function setup() {
    const customer = makeUser({
      email: 'customer@example.com',
      fullName: 'Nguyễn Văn An',
      emailVerifiedAt: VERIFIED_AT,
      role: 'customer',
    });
    const otherCustomer = makeUser({
      email: 'taken@example.com',
      emailVerifiedAt: VERIFIED_AT,
      role: 'customer',
    });
    const staff = makeUser({ email: 'staff@cinema.local', role: 'staff' });

    const users = createFakeUsersRepository([customer, otherCustomer, staff]);
    const signInMethods = createFakeSignInMethods({
      [customer.id]: ['password'],
      [otherCustomer.id]: ['google'],
    });
    const otpStore = createFakeOtpStore();
    const otp = new OtpService(otpStore, { secret: TEST_OTP_SECRET });
    const sentEmails: EmailChangeEmailInput[] = [];
    const mailer = {
      async send(input: EmailChangeEmailInput) {
        sentEmails.push(input);
        return { id: '00000000-0000-4000-8000-000000000001' };
      },
    };

    const service = new EmailChangeService(
      fakeDb,
      users as unknown as UsersRepository,
      signInMethods,
      otp,
      mailer,
    );

    return { customer, otherCustomer, staff, users, signInMethods, otp, sentEmails, service };
  }

  it.each<Exclude<Role, 'customer'>>(['staff', 'manager', 'admin'])(
    'forbids %s from requesting or confirming an email change (403 FORBIDDEN)',
    async (role) => {
      const { customer, sentEmails, service } = setup();

      await expect(
        service.requestChange({
          userId: customer.id,
          role,
          newEmail: 'next@example.com',
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);

      await expect(
        service.confirmChange({
          userId: customer.id,
          role,
          code: '123456',
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);

      expect(sentEmails).toHaveLength(0);
    },
  );

  it('also forbids an account whose stored role in the database is no longer customer', async () => {
    const { staff, otp, service } = setup();
    const code = await otp.issueCode({
      userId: staff.id,
      purpose: 'email_change',
      target: 'next@example.com',
    });

    await expect(
      service.requestChange({
        userId: staff.id,
        role: 'customer',
        newEmail: 'next@example.com',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await expect(
      service.confirmChange({
        userId: staff.id,
        role: 'customer',
        code,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects requesting a change to the current email with 422 USER.EMAIL_UNCHANGED', async () => {
    const { customer, sentEmails, service } = setup();

    await expect(
      service.requestChange({
        userId: customer.id,
        role: 'customer',
        newEmail: customer.email,
      }),
    ).rejects.toBeInstanceOf(UserEmailUnchangedException);

    expect(sentEmails).toHaveLength(0);
  });

  it('issues an email_change OTP and sends it even when newEmail is already registered', async () => {
    const { customer, otherCustomer, sentEmails, service } = setup();

    await service.requestChange({
      userId: customer.id,
      role: 'customer',
      newEmail: otherCustomer.email,
      requestId: 'req-email-1',
    });

    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]).toMatchObject({
      template: 'email-change',
      to: otherCustomer.email,
      data: {
        fullName: customer.fullName,
        expiresInMinutes: OTP_TTL_MINUTES,
      },
      requestId: 'req-email-1',
    });
    expect(sentEmails[0]?.data.code).toMatch(OTP_CODE_PATTERN);
  });

  it('enforces the 60-second resend cooldown with 429 AUTH.OTP_RESEND_TOO_SOON', async () => {
    const { customer, service } = setup();

    await service.requestChange({
      userId: customer.id,
      role: 'customer',
      newEmail: 'next@example.com',
    });

    await expect(
      service.requestChange({
        userId: customer.id,
        role: 'customer',
        newEmail: 'next@example.com',
      }),
    ).rejects.toBeInstanceOf(OtpResendTooSoonException);
  });

  it('confirms a valid code, updates the email, preserves emailVerifiedAt, and returns the profile', async () => {
    const { customer, users, sentEmails, service } = setup();

    await service.requestChange({
      userId: customer.id,
      role: 'customer',
      newEmail: 'fresh@example.com',
    });
    const code = sentEmails[0]!.data.code;

    vi.advanceTimersByTime(30_000);
    const profile = await service.confirmChange({
      userId: customer.id,
      role: 'customer',
      code,
    });

    expect(profile).toMatchObject({
      id: customer.id,
      email: 'fresh@example.com',
      emailVerifiedAt: VERIFIED_AT,
      hasPassword: true,
    });
    expect((await users.findById(customer.id))?.email).toBe('fresh@example.com');
    expect((await users.findById(customer.id))?.emailVerifiedAt).toEqual(VERIFIED_AT);

    // The code is consumed after one use.
    await expect(
      service.confirmChange({
        userId: customer.id,
        role: 'customer',
        code,
      }),
    ).rejects.toBeInstanceOf(OtpInvalidException);
  });

  it('returns 409 USER.EMAIL_TAKEN at confirmation when another user owns newEmail', async () => {
    const { customer, otherCustomer, users, sentEmails, service } = setup();

    await service.requestChange({
      userId: customer.id,
      role: 'customer',
      newEmail: otherCustomer.email,
    });
    const code = sentEmails[0]!.data.code;

    await expect(
      service.confirmChange({
        userId: customer.id,
        role: 'customer',
        code,
      }),
    ).rejects.toBeInstanceOf(UserEmailTakenException);

    expect((await users.findById(customer.id))?.email).toBe('customer@example.com');
  });

  it('translates a concurrent Postgres 23505 unique violation into 409 USER.EMAIL_TAKEN', async () => {
    const { customer, users, otp, signInMethods } = setup();
    const racingUsers = {
      ...users,
      with() {
        return racingUsers as unknown as UsersRepository;
      },
      async updateEmail() {
        throw Object.assign(new Error('duplicate key value violates unique constraint'), {
          code: '23505',
        });
      },
    };
    const racingService = new EmailChangeService(
      fakeDb,
      racingUsers as unknown as UsersRepository,
      signInMethods,
      otp,
      { send: async () => undefined },
    );

    const code = await otp.issueCode({
      userId: customer.id,
      purpose: 'email_change',
      target: 'race@example.com',
    });

    await expect(
      racingService.confirmChange({ userId: customer.id, role: 'customer', code }),
    ).rejects.toBeInstanceOf(UserEmailTakenException);
  });

  it('rejects wrong codes with 422 AUTH.OTP_INVALID and locks out on the 5th bad attempt', async () => {
    const { customer, users, sentEmails, service } = setup();

    await service.requestChange({
      userId: customer.id,
      role: 'customer',
      newEmail: 'fresh@example.com',
    });
    const actual = sentEmails[0]!.data.code;
    const wrong = actual === '000000' ? '999999' : '000000';

    for (let i = 0; i < 4; i++) {
      await expect(
        service.confirmChange({ userId: customer.id, role: 'customer', code: wrong }),
      ).rejects.toBeInstanceOf(OtpInvalidException);
    }

    await expect(
      service.confirmChange({ userId: customer.id, role: 'customer', code: wrong }),
    ).rejects.toBeInstanceOf(OtpAttemptsExceededException);

    expect((await users.findById(customer.id))?.email).toBe('customer@example.com');
  });

  it('throws UnauthorizedException when the caller user does not exist', async () => {
    const { otp, service } = setup();
    const missingId = '00000000-0000-4000-8000-000000000099';
    const code = await otp.issueCode({
      userId: missingId,
      purpose: 'email_change',
      target: 'fresh@example.com',
    });

    await expect(
      service.requestChange({
        userId: missingId,
        role: 'customer',
        newEmail: 'fresh@example.com',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    await expect(
      service.confirmChange({ userId: missingId, role: 'customer', code }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
