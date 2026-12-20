import {
  CannotRevokeCurrentSessionException,
  SessionNotFoundException,
} from '@/modules/auth/auth.errors';
import type { AuthSession } from '@/modules/auth/model/auth.model';
import type { AuthRepository } from '@/modules/auth/model/auth.repository';
import { SessionsService } from '@/modules/auth/services/sessions.service';
import type { UsersRepository } from '@/modules/users/model/users.repository';
import type { Db } from '@repo/backend/database';
import { makeSession } from '@test/support/factories/sessions';
import { makeUser } from '@test/support/factories/users';
import { createFakeAuthRepository } from '@test/support/fakes/auth.repository';
import { transactionRepo } from '@test/support/fakes/transaction';
import { createFakeUsersRepository } from '@test/support/fakes/users.repository';
import type { Knex } from 'knex';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fakeTrx = {} as Knex.Transaction;
const fakeDb = {
  transaction: <T>(fn: (trx: Knex.Transaction) => Promise<T>) => fn(fakeTrx),
} as unknown as Db;

const NOW = new Date('2026-12-10T12:00:00.000Z');
const caller = makeUser();
const otherUser = makeUser();
const unknownSessionId = '00000000-0000-4000-8000-000000000099';

function setup(initialSessions: readonly AuthSession[]) {
  const users = createFakeUsersRepository([caller, otherUser]);
  const auth = createFakeAuthRepository(initialSessions);
  const service = new SessionsService(
    fakeDb,
    transactionRepo(fakeTrx, users, []) as unknown as UsersRepository,
    transactionRepo(fakeTrx, auth, ['listActiveSessions']) as unknown as AuthRepository,
  );
  return { auth, service };
}

describe('SessionsService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('lists only active sessions of the caller, ordered from most recently refreshed to oldest', async () => {
    const older = makeSession({
      userId: caller.id,
      remember: true,
      createdAt: new Date('2026-12-08T08:00:00.000Z'),
      lastRefreshedAt: new Date('2026-12-09T09:00:00.000Z'),
    });
    const newer = makeSession({
      userId: caller.id,
      remember: true,
      createdAt: new Date('2026-12-09T08:00:00.000Z'),
      lastRefreshedAt: new Date('2026-12-10T11:00:00.000Z'),
    });
    const expired = makeSession({
      userId: caller.id,
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
    });
    const revoked = makeSession({
      userId: caller.id,
      remember: true,
      createdAt: new Date('2026-12-10T01:00:00.000Z'),
      revokedAt: new Date('2026-12-10T02:00:00.000Z'),
      revokedReason: 'logout',
    });
    const belongsToOther = makeSession({
      userId: otherUser.id,
      remember: true,
      createdAt: new Date('2026-12-10T10:00:00.000Z'),
    });

    const { service } = setup([older, newer, expired, revoked, belongsToOther]);

    const result = await service.list(caller.id);
    expect(result.map((s) => s.id)).toEqual([newer.id, older.id]);
  });

  it('revokes another active session of the caller with reason session_deleted', async () => {
    const current = makeSession({ userId: caller.id, createdAt: NOW });
    const target = makeSession({
      userId: caller.id,
      createdAt: new Date('2026-12-10T08:00:00.000Z'),
    });
    const { auth, service } = setup([current, target]);

    await service.revoke({
      userId: caller.id,
      sessionId: target.id,
      currentSessionId: current.id,
    });

    expect(auth.getSession(target.id)).toMatchObject({
      revokedAt: NOW,
      revokedReason: 'session_deleted',
    });
    expect(auth.getSession(current.id)?.revokedAt).toBeNull();
  });

  it('rejects revoking the current session with 422 CannotRevokeCurrentSessionException', async () => {
    const current = makeSession({ userId: caller.id, createdAt: NOW });
    const { auth, service } = setup([current]);

    await expect(
      service.revoke({
        userId: caller.id,
        sessionId: current.id,
        currentSessionId: current.id,
      }),
    ).rejects.toBeInstanceOf(CannotRevokeCurrentSessionException);

    expect(auth.getSession(current.id)?.revokedAt).toBeNull();
  });

  it('rejects revoking another user session with 404 SessionNotFoundException', async () => {
    const current = makeSession({ userId: caller.id, createdAt: NOW });
    const otherSession = makeSession({ userId: otherUser.id, createdAt: NOW });
    const { auth, service } = setup([current, otherSession]);

    await expect(
      service.revoke({
        userId: caller.id,
        sessionId: otherSession.id,
        currentSessionId: current.id,
      }),
    ).rejects.toBeInstanceOf(SessionNotFoundException);

    expect(auth.getSession(otherSession.id)?.revokedAt).toBeNull();
  });

  it('rejects missing, expired, or already-revoked sessions with 404 SessionNotFoundException', async () => {
    const current = makeSession({ userId: caller.id, createdAt: NOW });
    const expired = makeSession({
      userId: caller.id,
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
    });
    const alreadyRevoked = makeSession({
      userId: caller.id,
      createdAt: new Date('2026-12-10T08:00:00.000Z'),
      revokedAt: new Date('2026-12-10T09:00:00.000Z'),
      revokedReason: 'logout',
    });
    const { auth, service } = setup([current, expired, alreadyRevoked]);

    for (const sessionId of [unknownSessionId, expired.id, alreadyRevoked.id]) {
      await expect(
        service.revoke({
          userId: caller.id,
          sessionId,
          currentSessionId: current.id,
        }),
      ).rejects.toBeInstanceOf(SessionNotFoundException);
    }

    expect(auth.getSession(alreadyRevoked.id)?.revokedReason).toBe('logout');
  });
});
