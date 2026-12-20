import {
  AUTH_ERROR_CODE,
  CurrentPasswordInvalidException,
  OtpInvalidException,
  OtpResendTooSoonException,
  PasswordNotSetException,
  PasswordUnchangedException,
} from '@/modules/auth/auth.errors';
import {
  changePasswordBodySchema,
  forgotPasswordBodySchema,
  resetPasswordBodySchema,
} from '@/modules/auth/http/auth.dto';
import type { AuthIdentity } from '@/modules/auth/model/auth.model';
import type { AuthRepository } from '@/modules/auth/model/auth.repository';
import type { AuthService } from '@/modules/auth/services/auth.service';
import { verifyPassword } from '@/modules/auth/services/password';
import { PasswordService } from '@/modules/auth/services/password.service';
import type { AuthMailer, AuthOtp } from '@/modules/auth/services/registration.service';
import type { UsersRepository } from '@/modules/users/model/users.repository';
import { ServiceUnavailableException, UnauthorizedException } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { makeUser } from '@test/support/factories/users';
import { transactionRepo } from '@test/support/fakes/transaction';
import { createFakeUsersRepository } from '@test/support/fakes/users.repository';
import { bearer, createTestApp } from '@test/support/helpers';
import bcrypt from 'bcrypt';
import type { Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const OLD_PASSWORD = 'old-password-123';
const NEW_PASSWORD = 'new-password-456';
const CURRENT_SESSION_ID = '00000000-0000-4000-8000-000000000011';

const fakeTrx = { __fakeTrx: true } as unknown as Knex.Transaction;
const fakeDb = {
  transaction: <T>(fn: (trx: Knex.Transaction) => Promise<T>) => fn(fakeTrx),
} as unknown as Db;

let oldPasswordHash: string;

beforeAll(async () => {
  oldPasswordHash = await bcrypt.hash(OLD_PASSWORD, 4);
});

function createFakePasswordRepo(initial: AuthIdentity | undefined) {
  let stored = initial ? { ...initial } : undefined;
  let beforeLock: (() => void) | undefined;

  const repo: Pick<
    AuthRepository,
    'findIdentity' | 'lockPasswordIdentity' | 'createPasswordIdentity' | 'updatePasswordHash'
  > & {
    current(): AuthIdentity | undefined;
    onLock(hook: () => void): void;
    set(next: AuthIdentity | undefined): void;
  } = {
    async findIdentity(userId, provider) {
      if (!stored || stored.userId !== userId || stored.provider !== provider) return undefined;
      return { ...stored };
    },
    async lockPasswordIdentity(userId) {
      beforeLock?.();
      if (!stored || stored.userId !== userId || stored.provider !== 'password') return undefined;
      return { ...stored };
    },
    async createPasswordIdentity(userId, secretHash) {
      stored = {
        id: randomUUID(),
        userId,
        provider: 'password',
        secretHash,
      };
    },
    async updatePasswordHash(id, secretHash) {
      if (stored?.id === id) {
        stored = { ...stored, secretHash };
      }
    },
    current() {
      return stored && { ...stored };
    },
    onLock(hook) {
      beforeLock = hook;
    },
    set(next) {
      stored = next ? { ...next } : undefined;
    },
  };

  return repo;
}

function setup({
  hasPassword = true,
  status = 'active',
  emailVerifiedAt = new Date('2026-01-01T00:00:00Z'),
}: {
  hasPassword?: boolean;
  status?: 'active' | 'banned';
  emailVerifiedAt?: Date | null;
} = {}) {
  const user = makeUser({ status, emailVerifiedAt });
  const users = createFakeUsersRepository([user]);
  const identity: AuthIdentity | undefined = hasPassword
    ? {
        id: randomUUID(),
        userId: user.id,
        provider: 'password',
        secretHash: oldPasswordHash,
      }
    : undefined;
  const repo = createFakePasswordRepo(identity);
  const revokeSessions = vi.fn().mockResolvedValue(2);
  const auth = { revokeSessions } as unknown as AuthService;
  const otp = {
    issueCode: vi.fn().mockResolvedValue('654321'),
    verifyCode: vi.fn().mockResolvedValue(user.email),
    ttlMinutes: 10,
  };
  const mailer = {
    send: vi.fn().mockResolvedValue({ id: randomUUID() }),
  };
  const service = new PasswordService(
    fakeDb,
    transactionRepo(fakeTrx, users, ['findByEmail']) as unknown as UsersRepository,
    transactionRepo(fakeTrx, repo, ['findIdentity']) as unknown as AuthRepository,
    auth,
    otp as unknown as AuthOtp,
    mailer as unknown as AuthMailer,
  );
  return { user, users, repo, revokeSessions, otp, mailer, service };
}

describe('PasswordService', () => {
  it('rejects accounts without a password identity with AUTH.PASSWORD_NOT_SET', async () => {
    const { user, revokeSessions, service } = setup({ hasPassword: false });

    await expect(
      service.changePassword({
        userId: user.id,
        sessionId: CURRENT_SESSION_ID,
        currentPassword: 'any-password',
        newPassword: NEW_PASSWORD,
      }),
    ).rejects.toMatchObject({
      code: AUTH_ERROR_CODE.PASSWORD_NOT_SET,
    });
    await expect(
      service.changePassword({
        userId: user.id,
        sessionId: CURRENT_SESSION_ID,
        currentPassword: 'any-password',
        newPassword: NEW_PASSWORD,
      }),
    ).rejects.toBeInstanceOf(PasswordNotSetException);
    expect(revokeSessions).not.toHaveBeenCalled();
  });

  it('rejects a wrong current password with 422 AUTH.CURRENT_PASSWORD_INVALID', async () => {
    const { user, repo, revokeSessions, service } = setup();

    await expect(
      service.changePassword({
        userId: user.id,
        sessionId: CURRENT_SESSION_ID,
        currentPassword: 'wrong-password',
        newPassword: NEW_PASSWORD,
      }),
    ).rejects.toBeInstanceOf(CurrentPasswordInvalidException);

    expect(repo.current()?.secretHash).toBe(oldPasswordHash);
    expect(revokeSessions).not.toHaveBeenCalled();
  });

  it('rejects a new password identical to the current password with AUTH.PASSWORD_UNCHANGED', async () => {
    const { user, repo, revokeSessions, service } = setup();

    await expect(
      service.changePassword({
        userId: user.id,
        sessionId: CURRENT_SESSION_ID,
        currentPassword: OLD_PASSWORD,
        newPassword: OLD_PASSWORD,
      }),
    ).rejects.toBeInstanceOf(PasswordUnchangedException);

    expect(repo.current()?.secretHash).toBe(oldPasswordHash);
    expect(revokeSessions).not.toHaveBeenCalled();
  });

  it('updates the bcrypt hash and revokes other sessions with password_changed and exceptSessionId', async () => {
    const { user, repo, revokeSessions, service } = setup();

    await service.changePassword({
      userId: user.id,
      sessionId: CURRENT_SESSION_ID,
      currentPassword: OLD_PASSWORD,
      newPassword: NEW_PASSWORD,
    });

    const updatedHash = repo.current()?.secretHash ?? null;
    expect(updatedHash).not.toBe(oldPasswordHash);
    expect(await verifyPassword(NEW_PASSWORD, updatedHash)).toBe(true);
    expect(await verifyPassword(OLD_PASSWORD, updatedHash)).toBe(false);

    expect(revokeSessions).toHaveBeenCalledTimes(1);
    expect(revokeSessions).toHaveBeenCalledWith(fakeTrx, user.id, 'password_changed', {
      exceptSessionId: CURRENT_SESSION_ID,
    });
  }, 15_000);

  it('aborts when the password identity changes or disappears before acquiring the row lock', async () => {
    const changed = setup();
    changed.repo.onLock(() => {
      const current = changed.repo.current();
      if (current) changed.repo.set({ ...current, secretHash: '$2b$04$different' });
    });
    await expect(
      changed.service.changePassword({
        userId: changed.user.id,
        sessionId: CURRENT_SESSION_ID,
        currentPassword: OLD_PASSWORD,
        newPassword: NEW_PASSWORD,
      }),
    ).rejects.toBeInstanceOf(CurrentPasswordInvalidException);
    expect(changed.revokeSessions).not.toHaveBeenCalled();

    const removed = setup();
    removed.repo.onLock(() => removed.repo.set(undefined));
    await expect(
      removed.service.changePassword({
        userId: removed.user.id,
        sessionId: CURRENT_SESSION_ID,
        currentPassword: OLD_PASSWORD,
        newPassword: NEW_PASSWORD,
      }),
    ).rejects.toBeInstanceOf(PasswordNotSetException);
    expect(removed.revokeSessions).not.toHaveBeenCalled();
  }, 15_000);

  it('throws UnauthorizedException when the user row no longer exists at lock time', async () => {
    const unknownUserId = '00000000-0000-4000-8000-000000000099';
    const users = createFakeUsersRepository([]);
    const repo = createFakePasswordRepo({
      id: randomUUID(),
      userId: unknownUserId,
      provider: 'password',
      secretHash: oldPasswordHash,
    });
    const revokeSessions = vi.fn();
    const service = new PasswordService(
      fakeDb,
      transactionRepo(fakeTrx, users, ['findByEmail']) as unknown as UsersRepository,
      transactionRepo(fakeTrx, repo, ['findIdentity']) as unknown as AuthRepository,
      { revokeSessions } as unknown as AuthService,
      { issueCode: vi.fn(), verifyCode: vi.fn(), ttlMinutes: 10 } as unknown as AuthOtp,
      { send: vi.fn() } as unknown as AuthMailer,
    );

    await expect(
      service.changePassword({
        userId: unknownUserId,
        sessionId: CURRENT_SESSION_ID,
        currentPassword: OLD_PASSWORD,
        newPassword: NEW_PASSWORD,
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(revokeSessions).not.toHaveBeenCalled();
  });
});

describe('changePasswordBodySchema', () => {
  it.each([
    '12345678',
    'a'.repeat(72),
    // 6 characters, 8 UTF-8 bytes ('ậ' is 3 bytes).
    'mật123',
  ])('accepts 8–72 UTF-8 byte password %j', (value) => {
    expect(changePasswordBodySchema.shape.newPassword.safeParse(value).success).toBe(true);
  });

  it.each([
    '',
    '1234567',
    'a'.repeat(73),
    // 25 characters, 75 UTF-8 bytes.
    'ậ'.repeat(25),
  ])('rejects out-of-range UTF-8 byte password %j', (value) => {
    expect(changePasswordBodySchema.shape.newPassword.safeParse(value).success).toBe(false);
  });

  it('lets a short currentPassword pass validation so the service returns 422', () => {
    expect(
      changePasswordBodySchema.safeParse({
        currentPassword: 'short',
        newPassword: 'valid-new-password',
      }).success,
    ).toBe(true);
    expect(
      changePasswordBodySchema.safeParse({
        currentPassword: '',
        newPassword: 'valid-new-password',
      }).success,
    ).toBe(false);
  });
});

describe('POST /api/v1/auth/password/change without a database', () => {
  it('requires authentication and sets Cache-Control: no-store', async () => {
    const app = createTestApp();
    const res = await request(app)
      .post('/api/v1/auth/password/change')
      .send({ currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD });

    expect(res.status).toBe(401);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.code).toBe('UNAUTHORIZED');
  });

  it('validates newPassword length before touching the database', async () => {
    const app = createTestApp();
    const res = await request(app)
      .post('/api/v1/auth/password/change')
      .set('authorization', await bearer('customer'))
      .send({ currentPassword: OLD_PASSWORD, newPassword: 'short' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION');
    expect(res.body.errors).toEqual([expect.objectContaining({ field: 'newPassword' })]);
  });

  it('rate-limits per authenticated user rather than blocking other users on the same IP', async () => {
    const app = createTestApp({ env: { TRUST_PROXY: '1' } });
    const userAToken = await bearer('customer', '00000000-0000-4000-8000-0000000000a1');
    const userBToken = await bearer('customer', '00000000-0000-4000-8000-0000000000b2');

    // Validation runs after rateLimit, so a bad body exercises the counter without Postgres.
    for (let i = 0; i < 5; i++) {
      const res = await request(app)
        .post('/api/v1/auth/password/change')
        .set('x-forwarded-for', '203.0.113.10')
        .set('authorization', userAToken)
        .send({ currentPassword: OLD_PASSWORD, newPassword: 'short' });
      expect(res.status).toBe(400);
    }

    const blockedA = await request(app)
      .post('/api/v1/auth/password/change')
      .set('x-forwarded-for', '203.0.113.10')
      .set('authorization', userAToken)
      .send({ currentPassword: OLD_PASSWORD, newPassword: 'short' });
    expect(blockedA.status).toBe(429);
    expect(blockedA.body.code).toBe('TOO_MANY_REQUESTS');

    const allowedB = await request(app)
      .post('/api/v1/auth/password/change')
      .set('x-forwarded-for', '203.0.113.10')
      .set('authorization', userBToken)
      .send({ currentPassword: OLD_PASSWORD, newPassword: 'short' });
    expect(allowedB.status).toBe(400);
  });
});

describe('PasswordService options, forgotPassword and resetPassword', () => {
  it('returns action "change" when the account has a password identity and "set_via_email" otherwise', async () => {
    const withPassword = setup({ hasPassword: true });
    await expect(withPassword.service.getOptions(withPassword.user.id)).resolves.toEqual({
      action: 'change',
    });

    const withoutPassword = setup({ hasPassword: false });
    await expect(withoutPassword.service.getOptions(withoutPassword.user.id)).resolves.toEqual({
      action: 'set_via_email',
    });
  });

  it('issues a password_reset OTP and emails an active account past cooldown', async () => {
    const { user, otp, mailer, service } = setup();

    await service.forgotPassword({ email: user.email, requestId: 'req-1' });

    expect(otp.issueCode).toHaveBeenCalledWith({
      userId: user.id,
      purpose: 'password_reset',
      target: user.email,
    });
    expect(mailer.send).toHaveBeenCalledWith(
      expect.objectContaining({
        template: 'password-reset',
        to: user.email,
        data: { fullName: user.fullName, code: '654321', expiresInMinutes: 10 },
        requestId: 'req-1',
      }),
    );
  });

  it('silently resolves forgotPassword for banned accounts, unknown emails, and cooldown', async () => {
    const banned = setup({ status: 'banned' });
    await expect(
      banned.service.forgotPassword({ email: banned.user.email }),
    ).resolves.toBeUndefined();
    expect(banned.otp.issueCode).not.toHaveBeenCalled();
    expect(banned.mailer.send).not.toHaveBeenCalled();

    const unknown = setup();
    await expect(
      unknown.service.forgotPassword({ email: 'missing@example.com' }),
    ).resolves.toBeUndefined();
    expect(unknown.otp.issueCode).not.toHaveBeenCalled();
    expect(unknown.mailer.send).not.toHaveBeenCalled();

    const cooling = setup();
    cooling.otp.issueCode.mockRejectedValueOnce(
      new OtpResendTooSoonException({ retryAfterSeconds: 45 }),
    );
    await expect(
      cooling.service.forgotPassword({ email: cooling.user.email }),
    ).resolves.toBeUndefined();
    expect(cooling.mailer.send).not.toHaveBeenCalled();
  });

  it('propagates 503 ServiceUnavailableException when Redis fails during forgotPassword', async () => {
    const { user, otp, mailer, service } = setup();
    otp.issueCode.mockRejectedValueOnce(new ServiceUnavailableException());

    await expect(service.forgotPassword({ email: user.email })).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('updates an existing password identity and revokes all sessions with password_reset', async () => {
    const { user, users, repo, otp, revokeSessions, service } = setup({ hasPassword: true });
    const verifiedBefore = user.emailVerifiedAt;

    await service.resetPassword({
      email: user.email,
      code: '654321',
      newPassword: NEW_PASSWORD,
    });

    expect(otp.verifyCode).toHaveBeenCalledWith({
      userId: user.id,
      purpose: 'password_reset',
      code: '654321',
    });
    const updated = repo.current();
    expect(updated?.secretHash).toBeDefined();
    expect(await verifyPassword(NEW_PASSWORD, updated!.secretHash!)).toBe(true);
    expect(revokeSessions).toHaveBeenCalledWith(fakeTrx, user.id, 'password_reset');
    expect((await users.findById(user.id))?.emailVerifiedAt).toEqual(verifiedBefore);
  }, 15_000);

  it('creates a password identity for Google-only accounts, marks email verified if needed, and revokes sessions', async () => {
    const { user, users, repo, revokeSessions, service } = setup({
      hasPassword: false,
      emailVerifiedAt: null,
    });

    await service.resetPassword({
      email: user.email,
      code: '654321',
      newPassword: NEW_PASSWORD,
    });

    const created = repo.current();
    expect(created).toBeDefined();
    expect(created?.provider).toBe('password');
    expect(await verifyPassword(NEW_PASSWORD, created!.secretHash!)).toBe(true);
    expect((await users.findById(user.id))?.emailVerifiedAt).toBeInstanceOf(Date);
    expect(revokeSessions).toHaveBeenCalledWith(fakeTrx, user.id, 'password_reset');
  }, 15_000);

  it.each([
    { reason: 'no recipient', target: undefined },
    { reason: 'a different recipient', target: 'another@example.com' },
  ])('rejects resetPassword when the OTP has $reason', async ({ target }) => {
    const { user, repo, otp, revokeSessions, service } = setup();
    otp.verifyCode.mockResolvedValueOnce(target);

    await expect(
      service.resetPassword({ email: user.email, code: '654321', newPassword: NEW_PASSWORD }),
    ).rejects.toMatchObject({ code: AUTH_ERROR_CODE.OTP_INVALID });

    expect(repo.current()?.secretHash).toBe(oldPasswordHash);
    expect(revokeSessions).not.toHaveBeenCalled();
  });

  it('rejects resetPassword with AUTH.OTP_INVALID for wrong codes, unknown emails, and banned accounts', async () => {
    const wrongCode = setup();
    wrongCode.otp.verifyCode.mockRejectedValueOnce(new OtpInvalidException());
    await expect(
      wrongCode.service.resetPassword({
        email: wrongCode.user.email,
        code: '000000',
        newPassword: NEW_PASSWORD,
      }),
    ).rejects.toMatchObject({ code: AUTH_ERROR_CODE.OTP_INVALID });
    expect(wrongCode.revokeSessions).not.toHaveBeenCalled();

    const unknown = setup();
    await expect(
      unknown.service.resetPassword({
        email: 'missing@example.com',
        code: '654321',
        newPassword: NEW_PASSWORD,
      }),
    ).rejects.toMatchObject({ code: AUTH_ERROR_CODE.OTP_INVALID });
    expect(unknown.otp.verifyCode).not.toHaveBeenCalled();

    const banned = setup({ status: 'banned' });
    await expect(
      banned.service.resetPassword({
        email: banned.user.email,
        code: '654321',
        newPassword: NEW_PASSWORD,
      }),
    ).rejects.toMatchObject({ code: AUTH_ERROR_CODE.OTP_INVALID });
    expect(banned.otp.verifyCode).not.toHaveBeenCalled();
    expect(banned.revokeSessions).not.toHaveBeenCalled();
  });
});

describe('forgotPasswordBodySchema and resetPasswordBodySchema', () => {
  it('normalizes uppercase emails to lowercase and validates code and 8–72 UTF-8 byte passwords', () => {
    expect(forgotPasswordBodySchema.parse({ email: ' User@Example.COM ' })).toEqual({
      email: 'user@example.com',
    });

    expect(
      resetPasswordBodySchema.parse({
        email: 'User@Example.COM',
        code: '123456',
        newPassword: 'mật123',
      }),
    ).toEqual({
      email: 'user@example.com',
      code: '123456',
      newPassword: 'mật123',
    });

    expect(
      resetPasswordBodySchema.safeParse({
        email: 'user@example.com',
        code: '12345',
        newPassword: 'valid-password',
      }).success,
    ).toBe(false);

    expect(
      resetPasswordBodySchema.safeParse({
        email: 'user@example.com',
        code: '123456',
        newPassword: 'a'.repeat(73),
      }).success,
    ).toBe(false);
  });
});

describe('password options, forgot, and reset routes without a database', () => {
  it('GET /api/v1/auth/password/options requires authentication and sets Cache-Control: no-store', async () => {
    const app = createTestApp();
    const res = await request(app).get('/api/v1/auth/password/options');

    expect(res.status).toBe(401);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.code).toBe('UNAUTHORIZED');
  });

  it('POST /api/v1/auth/password/forgot validates body and rate-limits per normalized email', async () => {
    const app = createTestApp({ env: { TRUST_PROXY: '1' } });

    // Invalid email triggers 400 after rateLimit without touching Postgres; emailKey hashes '' consistently.
    for (let i = 0; i < 5; i++) {
      const res = await request(app)
        .post('/api/v1/auth/password/forgot')
        .set('x-forwarded-for', `203.0.113.${20 + i}`)
        .send({ email: 'not-an-email' });
      expect(res.status).toBe(400);
      expect(res.headers['cache-control']).toBe('no-store');
    }

    const emailBlocked = await request(app)
      .post('/api/v1/auth/password/forgot')
      .set('x-forwarded-for', '203.0.113.99')
      .send({ email: 'not-an-email' });
    expect(emailBlocked.status).toBe(429);
    expect(emailBlocked.body.code).toBe('TOO_MANY_REQUESTS');
  });

  it('POST /api/v1/auth/password/reset validates body and rate-limits per normalized email', async () => {
    const app = createTestApp({ env: { TRUST_PROXY: '1' } });

    for (let i = 0; i < 10; i++) {
      const res = await request(app)
        .post('/api/v1/auth/password/reset')
        .set('x-forwarded-for', `203.0.113.${30 + i}`)
        .send({ email: i % 2 === 0 ? 'Reset@Example.com' : 'reset@example.com', code: 'bad' });
      expect(res.status).toBe(400);
      expect(res.headers['cache-control']).toBe('no-store');
    }

    const blocked = await request(app)
      .post('/api/v1/auth/password/reset')
      .set('x-forwarded-for', '203.0.113.99')
      .send({ email: 'RESET@EXAMPLE.COM', code: 'bad' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('TOO_MANY_REQUESTS');
  });
});
