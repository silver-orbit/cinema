import { describe, expect, it } from 'vitest';
import { redactOutboxPayload } from '@/modules/emails/model/emails.model';
import {
  isEmailExpired,
  MAX_SEND_ATTEMPTS,
  nextSendLease,
  planFailureOutcome,
  RETRY_BACKOFF_MINUTES,
  SEND_LEASE_MS,
} from '@/modules/emails/services/emails.policy';

describe('planFailureOutcome', () => {
  const now = new Date('2026-12-08T12:00:00.000Z');
  const minuteMs = 60 * 1000;

  it.each([
    { previousAttempts: 0, expectedAttempts: 1, backoffMinutes: 1 },
    { previousAttempts: 1, expectedAttempts: 2, backoffMinutes: 5 },
    { previousAttempts: 2, expectedAttempts: 3, backoffMinutes: 15 },
    { previousAttempts: 3, expectedAttempts: 4, backoffMinutes: 60 },
  ])(
    'schedules retry #$expectedAttempts after $backoffMinutes min when previousAttempts=$previousAttempts',
    ({ previousAttempts, expectedAttempts, backoffMinutes }) => {
      const outcome = planFailureOutcome(previousAttempts, now);

      expect(outcome).toEqual({
        status: 'pending',
        attempts: expectedAttempts,
        availableAt: new Date(now.getTime() + backoffMinutes * minuteMs),
      });
    },
  );

  it('transitions to failed once MAX_SEND_ATTEMPTS is reached', () => {
    expect(RETRY_BACKOFF_MINUTES).toEqual([1, 5, 15, 60]);
    expect(MAX_SEND_ATTEMPTS).toBe(5);

    expect(planFailureOutcome(4, now)).toEqual({
      status: 'failed',
      attempts: 5,
    });
    expect(planFailureOutcome(5, now)).toEqual({
      status: 'failed',
      attempts: 6,
    });
  });

  it('computes the in-flight send lease from now', () => {
    expect(nextSendLease(now)).toEqual(new Date(now.getTime() + SEND_LEASE_MS));
  });

  it('treats codes at or past createdAt + expiresInMinutes as expired', () => {
    const expiresAt = new Date(now.getTime() + 10 * minuteMs);
    expect(isEmailExpired(now, 10, new Date(expiresAt.getTime() - 1))).toBe(false);
    expect(isEmailExpired(now, 10, expiresAt)).toBe(true);
    expect(isEmailExpired(now, 10, new Date(expiresAt.getTime() + 1))).toBe(true);
  });
});

describe('redactOutboxPayload', () => {
  it('strips the OTP code without mutating the original payload', () => {
    const original = {
      fullName: 'Nguyen Van A',
      code: '987654',
      expiresInMinutes: 10,
    };

    const redacted = redactOutboxPayload(original);

    expect(redacted).toEqual({
      fullName: 'Nguyen Van A',
      expiresInMinutes: 10,
    });
    expect(redacted).not.toHaveProperty('code');
    expect(original.code).toBe('987654');
  });
});
