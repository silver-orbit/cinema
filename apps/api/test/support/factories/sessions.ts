import { randomUUID } from 'node:crypto';
import { AccessTokenService } from '@/common/auth';
import type { Db } from '@repo/backend/database';
import { isCinemaRole, type Role } from '@repo/contracts';
import { testConfig } from '@test/support/helpers';
import { makeUserRow } from './users';
import type { AuthSession } from '@/modules/auth/model/auth.model';
import { newSessionExpiry } from '@/modules/auth/services/auth.policy';

export function makeSession(overrides: Partial<AuthSession> = {}): AuthSession {
  const createdAt = overrides.createdAt ?? new Date('2026-12-01T00:00:00.000Z');
  const remember = overrides.remember ?? false;
  return {
    id: randomUUID(),
    userId: randomUUID(),
    remember,
    createdAt,
    lastRefreshedAt: createdAt,
    ...newSessionExpiry(remember, createdAt),
    revokedAt: null,
    revokedReason: null,
    userAgent: null,
    ipAddress: null,
    ...overrides,
  };
}

/** A signed-in account with a live session. */
export async function signInAs(db: Db, role: Role, cinemaId?: string) {
  const user = makeUserRow();
  await db('users').insert({
    ...user,
    role,
    ...(isCinemaRole(role) && { cinema_id: cinemaId }),
  });
  const sessionId = randomUUID();
  const later = new Date(Date.now() + 600_000);
  await db('auth_sessions').insert({
    id: sessionId,
    user_id: user.id,
    remember: false,
    last_refreshed_at: new Date(),
    idle_expires_at: later,
    absolute_expires_at: later,
  });
  const jwt = await new AccessTokenService(testConfig().auth.jwt).issue({
    userId: user.id,
    sessionId,
    role,
    cinemaId,
  });
  return { id: user.id, fullName: user.full_name, authorization: `Bearer ${jwt}` };
}
