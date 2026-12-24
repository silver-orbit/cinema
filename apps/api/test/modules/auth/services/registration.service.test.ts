import {
  AccountBannedException,
  AUTH_ERROR_CODE,
  OtpAttemptsExceededException,
  OtpInvalidException,
  OtpResendTooSoonException,
} from '@/modules/auth/auth.errors';
import {
  registerBodySchema,
  resendVerificationBodySchema,
  verifyEmailBodySchema,
} from '@/modules/auth/http/auth.dto';
import type { AuthIdentity, ClientInfo } from '@/modules/auth/model/auth.model';
import type { AuthRepository } from '@/modules/auth/model/auth.repository';
import type { AuthService, SignInResult } from '@/modules/auth/services/auth.service';
import { OTP_CODE_PATTERN, OTP_TTL_MINUTES, OtpService } from '@/modules/auth/services/otp.service';
import { verifyPassword } from '@/modules/auth/services/password';
import {
  RegistrationService,
  type AuthEmailInput,
} from '@/modules/auth/services/registration.service';
import { type User } from '@/modules/users';
import type { NewUser, UpdateProfileParams } from '@/modules/users/model/users.model';
import { type UsersRepository } from '@/modules/users/model/users.repository';
import { UserEmailTakenException } from '@/modules/users/users.errors';
import type { Db } from '@repo/backend/database';
import { makeSession } from '@test/support/factories/sessions';
import { makeUser } from '@test/support/factories/users';
import { createFakeOtpStore } from '@test/support/fakes/otp.store';
import { transactionRepo } from '@test/support/fakes/transaction';
import { createTestApp, TEST_OTP_SECRET } from '@test/support/helpers';
import type { Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const NOW = new Date('2026-12-10T09:00:00.000Z');
const fakeTrx = { __fakeTrx: true } as unknown as Knex.Transaction;
const fakeDb = {
  transaction: <T>(fn: (trx: Knex.Transaction) => Promise<T>) => fn(fakeTrx),
} as unknown as Db;

function createInMemoryRepos(initialUsers: readonly User[] = []) {
  const users = initialUsers.map((u) => ({ ...u }));
  const identities: AuthIdentity[] = [];

  const usersRepo: Pick<
    UsersRepository,
    'findByEmail' | 'lockById' | 'createIfEmailFree' | 'updateProfile' | 'markEmailVerified'
  > & {
    getById(id: string): User | undefined;
  } = {
    async findByEmail(email) {
      const found = users.find((u) => u.email === email);
      return found && { ...found };
    },
    async lockById(id) {
      const found = users.find((u) => u.id === id);
      return found && { ...found };
    },
    async createIfEmailFree(input: NewUser) {
      if (users.some((u) => u.email === input.email)) return undefined;
      const now = new Date();
      const created: User = {
        id: randomUUID(),
        email: input.email,
        emailVerifiedAt: input.emailVerifiedAt,
        fullName: input.fullName,
        phone: null,
        dateOfBirth: null,
        role: input.role,
        cinemaId: input.cinemaId ?? null,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      users.push(created);
      return { ...created };
    },
    async updateProfile(id, params: UpdateProfileParams) {
      const found = users.find((u) => u.id === id);
      if (!found) return undefined;
      if (params.fullName !== undefined) found.fullName = params.fullName;
      found.updatedAt = new Date();
      return { ...found };
    },
    async markEmailVerified(id, at) {
      const found = users.find((u) => u.id === id);
      if (found && found.emailVerifiedAt === null) {
        found.emailVerifiedAt = at;
        found.updatedAt = at;
      }
    },
    getById(id) {
      const found = users.find((u) => u.id === id);
      return found && { ...found };
    },
  };

  const authRepo: Pick<
    AuthRepository,
    'createPasswordIdentity' | 'lockPasswordIdentity' | 'updatePasswordHash'
  > & {
    getPasswordIdentity(userId: string): AuthIdentity | undefined;
  } = {
    async createPasswordIdentity(userId, secretHash) {
      identities.push({ id: randomUUID(), userId, provider: 'password', secretHash });
    },
    async lockPasswordIdentity(userId) {
      const found = identities.find((i) => i.userId === userId && i.provider === 'password');
      return found && { ...found };
    },
    async updatePasswordHash(id, secretHash) {
      const found = identities.find((i) => i.id === id);
      if (found) found.secretHash = secretHash;
    },
    getPasswordIdentity(userId) {
      const found = identities.find((i) => i.userId === userId && i.provider === 'password');
      return found && { ...found };
    },
  };

  return { usersRepo, authRepo };
}

describe('RegistrationService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function setup(initialUsers: readonly User[] = []) {
    const { usersRepo, authRepo } = createInMemoryRepos(initialUsers);
    const otpStore = createFakeOtpStore();
    const otp = new OtpService(otpStore, { secret: TEST_OTP_SECRET });
    const sentEmails: AuthEmailInput[] = [];
    const mailer = {
      async send(input: AuthEmailInput) {
        sentEmails.push(input);
        return { id: randomUUID() };
      },
    };
    const createSession = vi
      .fn<AuthService['createSession']>()
      .mockImplementation(async (_trx, userId) => {
        const session = makeSession({ userId, createdAt: new Date() });
        const result: SignInResult = {
          session,
          refreshToken: 'refresh-token-fixture',
          accessToken: 'access-token-fixture',
          expiresIn: 900,
        };
        return result;
      });
    const auth = { createSession } as unknown as AuthService;

    const service = new RegistrationService(
      fakeDb,
      transactionRepo(fakeTrx, usersRepo, ['findByEmail']) as unknown as UsersRepository,
      transactionRepo(fakeTrx, authRepo, []) as unknown as AuthRepository,
      auth,
      otp,
      mailer,
    );

    return { usersRepo, authRepo, otp, sentEmails, createSession, service };
  }

  it('creates an unverified customer, hashes password with bcrypt cost 12, and emails an OTP', async () => {
    const { usersRepo, authRepo, sentEmails, service } = setup();

    const result = await service.register({
      email: 'new@example.com',
      password: 'first-password-123',
      fullName: 'Nguyễn Văn An',
      requestId: 'req-reg-1',
    });

    expect(result).toEqual({ email: 'new@example.com' });
    const created = await usersRepo.findByEmail('new@example.com');
    expect(created).toMatchObject({
      email: 'new@example.com',
      fullName: 'Nguyễn Văn An',
      role: 'customer',
      status: 'active',
      emailVerifiedAt: null,
    });

    const identity = authRepo.getPasswordIdentity(created!.id);
    expect(identity?.secretHash).toMatch(/^\$2[ab]\$12\$/);
    expect(await verifyPassword('first-password-123', identity?.secretHash ?? null)).toBe(true);

    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]).toMatchObject({
      template: 'email-verification',
      to: 'new@example.com',
      data: {
        fullName: 'Nguyễn Văn An',
        expiresInMinutes: OTP_TTL_MINUTES,
      },
      requestId: 'req-reg-1',
    });
    expect(sentEmails[0]?.data.code).toMatch(OTP_CODE_PATTERN);
  }, 15_000);

  it('updates fullName and password and resends OTP when the existing email is unverified', async () => {
    const { usersRepo, authRepo, sentEmails, service } = setup();

    await service.register({
      email: 'pending@example.com',
      password: 'old-password-123',
      fullName: 'Old Name',
    });
    const initialUser = await usersRepo.findByEmail('pending@example.com');
    const firstCode = sentEmails[0]!.data.code;

    // Advance past the 60-second resend cooldown.
    vi.advanceTimersByTime(61_000);

    const second = await service.register({
      email: 'pending@example.com',
      password: 'updated-password-456',
      fullName: 'Updated Name',
    });

    expect(second).toEqual({ email: 'pending@example.com' });
    const refreshedUser = usersRepo.getById(initialUser!.id);
    expect(refreshedUser?.fullName).toBe('Updated Name');
    expect(refreshedUser?.emailVerifiedAt).toBeNull();

    const identity = authRepo.getPasswordIdentity(initialUser!.id);
    expect(await verifyPassword('updated-password-456', identity?.secretHash ?? null)).toBe(true);
    expect(await verifyPassword('old-password-123', identity?.secretHash ?? null)).toBe(false);

    expect(sentEmails).toHaveLength(2);
    expect(sentEmails[1]?.data.fullName).toBe('Updated Name');
    expect(firstCode).toMatch(OTP_CODE_PATTERN);
  }, 15_000);

  it('rejects already-verified emails with 409 USER.EMAIL_TAKEN without sending mail', async () => {
    const verified = makeUser({
      email: 'verified@example.com',
      emailVerifiedAt: new Date('2026-12-01T00:00:00.000Z'),
    });
    const { sentEmails, service } = setup([verified]);

    await expect(
      service.register({
        email: 'verified@example.com',
        password: 'some-password-123',
        fullName: 'Someone Else',
      }),
    ).rejects.toBeInstanceOf(UserEmailTakenException);

    expect(sentEmails).toHaveLength(0);
  });

  it('keeps the original password and name when re-registration hits the OTP cooldown', async () => {
    const { usersRepo, authRepo, sentEmails, service } = setup();
    const email = 'cooldown@example.com';
    const originalPassword = 'some-password-123';

    await service.register({
      email,
      password: originalPassword,
      fullName: 'An',
    });

    await expect(
      service.register({
        email,
        password: 'some-password-456',
        fullName: 'Bình',
      }),
    ).rejects.toBeInstanceOf(OtpResendTooSoonException);

    const user = await usersRepo.findByEmail(email);
    const identity = authRepo.getPasswordIdentity(user!.id);
    expect(await verifyPassword(originalPassword, identity?.secretHash ?? null)).toBe(true);
    expect(user?.fullName).toBe('An');
    expect(sentEmails).toHaveLength(1);
  }, 15_000);

  it('verifies a valid code, marks emailVerifiedAt, and opens a non-remembered session', async () => {
    const unverified = makeUser({ email: 'verify@example.com', emailVerifiedAt: null });
    const { usersRepo, sentEmails, createSession, service } = setup([unverified]);
    await service.register({
      email: unverified.email,
      password: 'original-password-123',
      fullName: unverified.fullName,
    });
    const code = sentEmails[0]!.data.code;
    const client: ClientInfo = { userAgent: 'Mozilla/5.0', ipAddress: '203.0.113.5' };

    const result = await service.verifyEmail({
      email: 'verify@example.com',
      code,
      client,
    });

    expect(result.accessToken).toBe('access-token-fixture');
    expect(usersRepo.getById(unverified.id)?.emailVerifiedAt).toEqual(NOW);
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(createSession).toHaveBeenCalledWith(fakeTrx, unverified.id, {
      remember: false,
      client,
    });
  });

  it('rejects an OTP whose version does not match the locked password identity', async () => {
    const user = makeUser({ emailVerifiedAt: null });
    const { authRepo, usersRepo, otp, createSession, service } = setup([user]);
    await (authRepo as unknown as AuthRepository<Knex.Transaction>).createPasswordIdentity(
      user.id,
      'stored-password-hash',
    );
    vi.spyOn(otp, 'verifyCode').mockResolvedValueOnce('other-password-version');

    await expect(
      service.verifyEmail({
        email: user.email,
        code: '123456',
        client: { userAgent: null, ipAddress: null },
      }),
    ).rejects.toBeInstanceOf(OtpInvalidException);

    expect(usersRepo.getById(user.id)?.emailVerifiedAt).toBeNull();
    expect(createSession).not.toHaveBeenCalled();
  });

  it('returns the same 422 AUTH.OTP_INVALID for wrong code, unknown email, and verified email', async () => {
    const unverified = makeUser({ email: 'pending@example.com', emailVerifiedAt: null });
    const verified = makeUser({
      email: 'done@example.com',
      emailVerifiedAt: new Date('2026-12-01T00:00:00.000Z'),
    });
    const { otp, createSession, service } = setup([unverified, verified]);
    const code = await otp.issueCode({ subject: unverified.id, purpose: 'email_verification' });
    const wrong = code === '000000' ? '999999' : '000000';
    const client: ClientInfo = { userAgent: null, ipAddress: null };

    for (const attempt of [
      { email: 'pending@example.com', code: wrong },
      { email: 'unknown@example.com', code },
      { email: 'done@example.com', code },
    ]) {
      await expect(service.verifyEmail({ ...attempt, client })).rejects.toMatchObject({
        code: AUTH_ERROR_CODE.OTP_INVALID,
      });
      await expect(service.verifyEmail({ ...attempt, client })).rejects.toBeInstanceOf(
        OtpInvalidException,
      );
    }

    expect(createSession).not.toHaveBeenCalled();
  });

  it('locks out on the 5th wrong verification attempt and blocks banned accounts with 403', async () => {
    const unverified = makeUser({ email: 'attempts@example.com', emailVerifiedAt: null });
    const banned = makeUser({
      email: 'banned@example.com',
      emailVerifiedAt: null,
      status: 'banned',
    });
    const { otp, service } = setup([unverified, banned]);
    const actual = await otp.issueCode({ subject: unverified.id, purpose: 'email_verification' });
    const wrong = actual === '000000' ? '999999' : '000000';
    const client: ClientInfo = { userAgent: null, ipAddress: null };

    for (let i = 0; i < 4; i++) {
      await expect(
        service.verifyEmail({ email: 'attempts@example.com', code: wrong, client }),
      ).rejects.toBeInstanceOf(OtpInvalidException);
    }
    await expect(
      service.verifyEmail({ email: 'attempts@example.com', code: wrong, client }),
    ).rejects.toBeInstanceOf(OtpAttemptsExceededException);

    const bannedCode = await otp.issueCode({ subject: banned.id, purpose: 'email_verification' });
    await expect(
      service.verifyEmail({ email: 'banned@example.com', code: bannedCode, client }),
    ).rejects.toBeInstanceOf(AccountBannedException);
  });

  it('resends only for unverified active accounts and stays silent otherwise', async () => {
    const unverified = makeUser({ email: 'pending@example.com', emailVerifiedAt: null });
    const verified = makeUser({
      email: 'verified@example.com',
      emailVerifiedAt: new Date('2026-12-01T00:00:00.000Z'),
    });
    const banned = makeUser({
      email: 'banned@example.com',
      emailVerifiedAt: null,
      status: 'banned',
    });
    const { authRepo, sentEmails, service } = setup([unverified, verified, banned]);
    await (authRepo as unknown as AuthRepository<Knex.Transaction>).createPasswordIdentity(
      unverified.id,
      'stored-password-hash',
    );

    await service.resendVerification({ email: 'unknown@example.com' });
    await service.resendVerification({ email: 'verified@example.com' });
    await service.resendVerification({ email: 'banned@example.com' });
    expect(sentEmails).toHaveLength(0);

    await service.resendVerification({ email: 'pending@example.com', requestId: 'req-resend-1' });
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]).toMatchObject({
      template: 'email-verification',
      to: 'pending@example.com',
      requestId: 'req-resend-1',
    });
  });
});

describe('register, verify-email, and resend schemas', () => {
  it('normalizes uppercase email, trims fullName, and enforces 7/8/72/73 UTF-8 byte password bounds', () => {
    const parsed = registerBodySchema.safeParse({
      email: '  AN.Nguyen@Example.COM ',
      password: 'mật123', // 6 chars, 8 UTF-8 bytes
      fullName: '  Nguyễn Văn An  ',
    });
    expect(parsed).toEqual({
      success: true,
      data: {
        email: 'an.nguyen@example.com',
        password: 'mật123',
        fullName: 'Nguyễn Văn An',
      },
    });

    expect(
      registerBodySchema.safeParse({
        email: 'a@example.com',
        password: 'ậ'.repeat(24), // 72 UTF-8 bytes
        fullName: 'An',
      }).success,
    ).toBe(true);

    for (const badPassword of ['1234567', 'a'.repeat(73), 'mật12', `${'ậ'.repeat(24)}a`]) {
      expect(
        registerBodySchema.safeParse({
          email: 'a@example.com',
          password: badPassword,
          fullName: 'An',
        }).success,
      ).toBe(false);
    }

    expect(
      registerBodySchema.safeParse({
        email: 'a@example.com',
        password: 'valid-password',
        fullName: '   ',
      }).success,
    ).toBe(false);
    expect(
      registerBodySchema.safeParse({
        email: 'a@example.com',
        password: 'valid-password',
        fullName: 'a'.repeat(101),
      }).success,
    ).toBe(false);
  });

  it('normalizes email and validates 6-digit OTP code on verify and resend schemas', () => {
    expect(
      verifyEmailBodySchema.safeParse({ email: ' USER@Example.COM ', code: '004219' }),
    ).toEqual({
      success: true,
      data: { email: 'user@example.com', code: '004219' },
    });
    expect(
      verifyEmailBodySchema.safeParse({ email: 'user@example.com', code: '12345' }).success,
    ).toBe(false);

    expect(resendVerificationBodySchema.safeParse({ email: ' USER@Example.COM ' })).toEqual({
      success: true,
      data: { email: 'user@example.com' },
    });
  });
});

describe('registration routes without a database', () => {
  it('sets Cache-Control: no-store and validates bodies before touching stores', async () => {
    const app = createTestApp();

    for (const [path, body] of [
      ['/api/v1/auth/register', { email: 'bad', password: 'short', fullName: '' }],
      ['/api/v1/auth/verify-email', { email: 'bad', code: '12' }],
      ['/api/v1/auth/verify-email/resend', { email: 'bad' }],
    ] as const) {
      const res = await request(app).post(path).send(body);
      expect(res.status).toBe(400);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body.code).toBe('VALIDATION');
    }
  });

  it('rate-limits register and resend per normalized email and per IP, and verify per email', async () => {
    const app = createTestApp({ env: { TRUST_PROXY: '1' } });

    // 5 register attempts for the same email across different IPs exhaust the email bucket.
    for (let i = 0; i < 5; i++) {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .set('x-forwarded-for', `203.0.113.${i + 1}`)
        .send({
          email: i % 2 ? ' AN@example.com ' : 'an@example.com',
          password: 'x',
          fullName: '',
        });
      expect(res.status).toBe(400);
    }
    const blockedRegister = await request(app)
      .post('/api/v1/auth/register')
      .set('x-forwarded-for', '203.0.113.99')
      .send({ email: 'an@example.com', password: 'x', fullName: '' });
    expect(blockedRegister.status).toBe(429);
    expect(blockedRegister.body.code).toBe('TOO_MANY_REQUESTS');

    // 10 verify attempts for the same email exhaust the verify-email bucket.
    for (let i = 0; i < 10; i++) {
      const res = await request(app)
        .post('/api/v1/auth/verify-email')
        .set('x-forwarded-for', `198.51.100.${i + 1}`)
        .send({ email: 'verify@example.com', code: 'bad' });
      expect(res.status).toBe(400);
    }
    const blockedVerify = await request(app)
      .post('/api/v1/auth/verify-email')
      .set('x-forwarded-for', '198.51.100.99')
      .send({ email: 'VERIFY@example.com', code: 'bad' });
    expect(blockedVerify.status).toBe(429);
  });
});
