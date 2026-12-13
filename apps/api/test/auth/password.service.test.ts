import { randomUUID } from 'node:crypto';
import { UnauthorizedException } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import bcrypt from 'bcrypt';
import type { Knex } from 'knex';
import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AUTH_ERROR_CODE,
  CurrentPasswordInvalidException,
  PasswordNotSetException,
  PasswordUnchangedException,
} from '@/modules/auth/auth.errors';
import { changePasswordBodySchema } from '@/modules/auth/http/auth.dto';
import type { AuthIdentity } from '@/modules/auth/model/auth.model';
import type { AuthRepository } from '@/modules/auth/model/auth.repository';
import type { AuthService } from '@/modules/auth/services/auth.service';
import { verifyPassword } from '@/modules/auth/services/password';
import { PasswordService } from '@/modules/auth/services/password.service';
import type { AuthMailer, AuthOtp } from '@/modules/auth/services/registration.service';
import type { UsersRepository } from '@/modules/users';
import { makeUser } from '../factories/users';
import { createFakeUsersRepository } from '../fakes/users.repository';
import { bearer, createTestApp } from '../helpers';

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
    'with' | 'findIdentity' | 'lockPasswordIdentity' | 'updatePasswordHash'
  > & {
    current(): AuthIdentity | undefined;
    onLock(hook: () => void): void;
    set(next: AuthIdentity | undefined): void;
  } = {
    with() {
      return repo as unknown as AuthRepository;
    },
    async findIdentity(userId, provider) {
      if (!stored || stored.userId !== userId || stored.provider !== provider) return undefined;
      return { ...stored };
    },
    async lockPasswordIdentity(userId) {
      beforeLock?.();
      if (!stored || stored.userId !== userId || stored.provider !== 'password') return undefined;
      return { ...stored };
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

describe('PasswordService', () => {
  function setup({ hasPassword = true }: { hasPassword?: boolean } = {}) {
    const user = makeUser();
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
      issueCode: vi.fn(),
      verifyCode: vi.fn(),
      ttlMinutes: 10,
    } as unknown as AuthOtp;
    const mailer = { send: vi.fn() } as unknown as AuthMailer;
    const service = new PasswordService(
      fakeDb,
      users as unknown as UsersRepository,
      repo as unknown as AuthRepository,
      auth,
      otp,
      mailer,
    );
    return { user, repo, revokeSessions, service };
  }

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
  });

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
  });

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
      users as unknown as UsersRepository,
      repo as unknown as AuthRepository,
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
