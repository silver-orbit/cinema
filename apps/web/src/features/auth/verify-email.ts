import { ApiError } from '@/api/client';

/** Seconds to wait before resending a code: server Retry-After wins, else the local cooldown. */
export function resendCooldownSeconds(
  error: unknown,
  lastSentAt: number | undefined,
  now: number,
  cooldown = 60,
): number | undefined {
  if (error instanceof ApiError && error.retryAfterSeconds !== undefined) {
    return error.retryAfterSeconds;
  }
  if (lastSentAt === undefined) return undefined;
  const remaining = Math.ceil((lastSentAt + cooldown * 1000 - now) / 1000);
  return remaining > 0 ? remaining : undefined;
}
