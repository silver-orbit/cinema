import type { AuthSession } from '../model/auth.model';

const MINUTE = 60;
const DAY = 24 * 60 * MINUTE;

export const MAX_ACTIVE_SESSIONS = 5;

/** `idle`: since the last refresh. `absolute`: since login. */
export const SESSION_TTL_SECONDS = {
  remember: { idle: 7 * DAY, absolute: 30 * DAY },
  default: { idle: DAY, absolute: DAY },
} as const;

const addSeconds = (date: Date, seconds: number) => new Date(date.getTime() + seconds * 1000);

const ttlOf = (remember: boolean) => SESSION_TTL_SECONDS[remember ? 'remember' : 'default'];

export function newSessionExpiry(remember: boolean, now: Date) {
  const ttl = ttlOf(remember);
  return {
    idleExpiresAt: addSeconds(now, ttl.idle),
    absoluteExpiresAt: addSeconds(now, ttl.absolute),
  };
}

/** Never past the absolute expiry. */
export function nextIdleExpiry(session: AuthSession, now: Date): Date {
  const idle = addSeconds(now, ttlOf(session.remember).idle);
  return idle < session.absoluteExpiresAt ? idle : session.absoluteExpiresAt;
}

export function isSessionActive(session: AuthSession, now: Date): boolean {
  return (
    session.revokedAt === null && now < session.idleExpiresAt && now < session.absoluteExpiresAt
  );
}
