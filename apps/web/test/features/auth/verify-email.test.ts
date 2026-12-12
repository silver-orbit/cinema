import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/client';
import { resendCooldownSeconds } from '@/features/auth/verify-email';

describe('resendCooldownSeconds', () => {
  it('prefers the server Retry-After header', () => {
    const error = new ApiError(429, 'AUTH.OTP_RESEND_TOO_SOON', 'Slow down', [], undefined, 42);
    expect(resendCooldownSeconds(error, Date.now() - 55_000, Date.now())).toBe(42);
  });

  it('falls back to the remaining local cooldown from lastSentAt', () => {
    const now = 1_000_000;
    const lastSentAt = now - 20_000;
    expect(resendCooldownSeconds(new Error('boom'), lastSentAt, now)).toBe(40);
    expect(resendCooldownSeconds(new ApiError(429, 'X', 'x'), lastSentAt, now)).toBe(40);
  });

  it('returns undefined when the cooldown already expired or was never set', () => {
    const now = 1_000_000;
    expect(resendCooldownSeconds(new Error('boom'), now - 61_000, now)).toBeUndefined();
    expect(resendCooldownSeconds(new Error('boom'), undefined, now)).toBeUndefined();
  });
});
