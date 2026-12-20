import { randomUUID } from 'node:crypto';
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
