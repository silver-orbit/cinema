import { ServiceUnavailableException } from '@repo/backend';
import type { RedisClient } from '@repo/backend/redis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_ERROR_CODE,
  OtpAttemptsExceededException,
  OtpInvalidException,
  OtpResendTooSoonException,
} from '@/modules/auth/auth.errors';
import { RedisOtpStore } from '@/modules/auth/model/redis-otp.store';
import {
  formatOtpCode,
  hashOtpCode,
  newOtpCode,
  OTP_CODE_PATTERN,
  OTP_COOLDOWN_SECONDS,
  OTP_TTL_SECONDS,
  OtpService,
} from '@/modules/auth/services/otp.service';
import { createFakeOtpStore, type FakeOtpStore } from '@test/support/fakes/otp.store';
import { TEST_OTP_SECRET, TEST_USER_ID } from '@test/support/helpers';

function wrongCode(actual: string): string {
  return actual === '000000' ? '999999' : '000000';
}

describe('OtpService', () => {
  let store: FakeOtpStore;
  let service: OtpService;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T08:00:00.000Z'));
    store = createFakeOtpStore();
    service = new OtpService(store, { secret: TEST_OTP_SECRET });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('always produces 6-digit codes, preserving leading zeros', async () => {
    expect(formatOtpCode(0)).toBe('000000');
    expect(formatOtpCode(7)).toBe('000007');
    expect(formatOtpCode(42)).toBe('000042');
    expect(formatOtpCode(999_999)).toBe('999999');

    for (let i = 0; i < 50; i++) {
      expect(newOtpCode()).toMatch(OTP_CODE_PATTERN);
    }

    const issued = await service.issueCode({
      subject: TEST_USER_ID,
      purpose: 'email_verification',
    });
    expect(issued).toMatch(OTP_CODE_PATTERN);
  });

  it('stores only the HMAC-SHA256 hash and never exposes the raw code to OtpStore', async () => {
    const code = await service.issueCode({
      subject: TEST_USER_ID,
      purpose: 'email_verification',
    });

    const expectedHash = hashOtpCode(code, TEST_OTP_SECRET);
    const stored = store.peek('email_verification', TEST_USER_ID);

    expect(expectedHash).toMatch(/^[0-9a-f]{64}$/);
    expect(expectedHash).not.toBe(code);
    expect(stored?.codeHash).toBe(expectedHash);
    expect(store.saved).toHaveLength(1);
    expect(store.saved[0]?.codeHash).toBe(expectedHash);
    expect(store.saved[0]).not.toHaveProperty('code');
  });

  it('accepts a valid code once before the 10-minute expiry and returns target when present', async () => {
    const code = await service.issueCode({
      subject: TEST_USER_ID,
      purpose: 'email_change',
      target: 'new@cinema.local',
    });

    vi.advanceTimersByTime((OTP_TTL_SECONDS - 1) * 1000);

    await expect(
      service.verifyCode({ subject: TEST_USER_ID, purpose: 'email_change', code }),
    ).resolves.toBe('new@cinema.local');

    await expect(
      service.verifyCode({ subject: TEST_USER_ID, purpose: 'email_change', code }),
    ).rejects.toMatchObject({
      code: AUTH_ERROR_CODE.OTP_INVALID,
    });
  });

  it('rejects a code with AUTH.OTP_INVALID once 10 minutes have elapsed', async () => {
    const code = await service.issueCode({
      subject: TEST_USER_ID,
      purpose: 'password_reset',
    });

    vi.advanceTimersByTime(OTP_TTL_SECONDS * 1000);

    await expect(
      service.verifyCode({ subject: TEST_USER_ID, purpose: 'password_reset', code }),
    ).rejects.toBeInstanceOf(OtpInvalidException);
  });

  it('counts 4 wrong attempts as AUTH.OTP_INVALID, invalidates on the 5th with AUTH.OTP_ATTEMPTS_EXCEEDED, and returns AUTH.OTP_INVALID afterwards', async () => {
    const code = await service.issueCode({
      subject: TEST_USER_ID,
      purpose: 'email_verification',
    });
    const bad = wrongCode(code);

    for (let attempt = 1; attempt <= 4; attempt++) {
      await expect(
        service.verifyCode({ subject: TEST_USER_ID, purpose: 'email_verification', code: bad }),
      ).rejects.toBeInstanceOf(OtpInvalidException);
      expect(store.peek('email_verification', TEST_USER_ID)?.attempts).toBe(attempt);
    }

    await expect(
      service.verifyCode({ subject: TEST_USER_ID, purpose: 'email_verification', code: bad }),
    ).rejects.toBeInstanceOf(OtpAttemptsExceededException);
    expect(store.peek('email_verification', TEST_USER_ID)).toBeUndefined();

    // Even the previously valid code must now return AUTH.OTP_INVALID without leaking why.
    await expect(
      service.verifyCode({ subject: TEST_USER_ID, purpose: 'email_verification', code }),
    ).rejects.toBeInstanceOf(OtpInvalidException);
  });

  it('with uniformErrors answers the 5th wrong attempt like any wrong code, and still discards it', async () => {
    const code = await service.issueCode({ subject: TEST_USER_ID, purpose: 'booking_lookup' });
    const bad = wrongCode(code);
    const verify = (value: string) =>
      service.verifyCode({
        subject: TEST_USER_ID,
        purpose: 'booking_lookup',
        code: value,
        uniformErrors: true,
      });

    for (let attempt = 1; attempt <= 5; attempt++) {
      await expect(verify(bad)).rejects.toBeInstanceOf(OtpInvalidException);
    }
    expect(store.peek('booking_lookup', TEST_USER_ID)).toBeUndefined();
    await expect(verify(code)).rejects.toBeInstanceOf(OtpInvalidException);
  });

  it('still accepts the right code on the 5th attempt after 4 wrong tries', async () => {
    const code = await service.issueCode({
      subject: TEST_USER_ID,
      purpose: 'password_reset',
    });
    const bad = wrongCode(code);

    for (let i = 0; i < 4; i++) {
      await expect(
        service.verifyCode({ subject: TEST_USER_ID, purpose: 'password_reset', code: bad }),
      ).rejects.toBeInstanceOf(OtpInvalidException);
    }

    await expect(
      service.verifyCode({ subject: TEST_USER_ID, purpose: 'password_reset', code }),
    ).resolves.toBeUndefined();
  });

  it('invalidates the previous code and resets attempts when a new code is issued', async () => {
    const firstCode = await service.issueCode({
      subject: TEST_USER_ID,
      purpose: 'email_verification',
    });

    for (let i = 0; i < 3; i++) {
      await expect(
        service.verifyCode({
          subject: TEST_USER_ID,
          purpose: 'email_verification',
          code: wrongCode(firstCode),
        }),
      ).rejects.toBeInstanceOf(OtpInvalidException);
    }
    expect(store.peek('email_verification', TEST_USER_ID)?.attempts).toBe(3);

    vi.advanceTimersByTime(OTP_COOLDOWN_SECONDS * 1000);
    let secondCode = await service.issueCode({
      subject: TEST_USER_ID,
      purpose: 'email_verification',
    });
    while (secondCode === firstCode) {
      vi.advanceTimersByTime(OTP_COOLDOWN_SECONDS * 1000);
      secondCode = await service.issueCode({
        subject: TEST_USER_ID,
        purpose: 'email_verification',
      });
    }

    expect(store.peek('email_verification', TEST_USER_ID)?.attempts).toBe(0);

    await expect(
      service.verifyCode({
        subject: TEST_USER_ID,
        purpose: 'email_verification',
        code: firstCode,
      }),
    ).rejects.toBeInstanceOf(OtpInvalidException);

    await expect(
      service.verifyCode({
        subject: TEST_USER_ID,
        purpose: 'email_verification',
        code: secondCode,
      }),
    ).resolves.toBeUndefined();
  });

  it('blocks resending within 60 seconds with retryAfterSeconds and allows it after 60 seconds', async () => {
    const firstCode = await service.issueCode({
      subject: TEST_USER_ID,
      purpose: 'password_reset',
    });

    vi.advanceTimersByTime(25_000);

    await expect(
      service.issueCode({ subject: TEST_USER_ID, purpose: 'password_reset' }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof OtpResendTooSoonException &&
        err.code === AUTH_ERROR_CODE.OTP_RESEND_TOO_SOON &&
        err.retryAfterSeconds === 35
      );
    });

    // A rejected resend during cooldown leaves the existing code intact.
    expect(store.peek('password_reset', TEST_USER_ID)?.codeHash).toBe(
      hashOtpCode(firstCode, TEST_OTP_SECRET),
    );

    vi.advanceTimersByTime(35_000);

    const nextCode = await service.issueCode({
      subject: TEST_USER_ID,
      purpose: 'password_reset',
    });
    expect(nextCode).toMatch(OTP_CODE_PATTERN);
  });

  it('lets only one of two concurrent verifications with the valid code succeed', async () => {
    const code = await service.issueCode({
      subject: TEST_USER_ID,
      purpose: 'email_verification',
    });

    const results = await Promise.allSettled([
      service.verifyCode({ subject: TEST_USER_ID, purpose: 'email_verification', code }),
      service.verifyCode({ subject: TEST_USER_ID, purpose: 'email_verification', code }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toBeInstanceOf(OtpInvalidException);
  });

  it('isolates codes and cooldowns across purposes', async () => {
    const verifyEmailCode = await service.issueCode({
      subject: TEST_USER_ID,
      purpose: 'email_verification',
    });
    const resetCode = await service.issueCode({
      subject: TEST_USER_ID,
      purpose: 'password_reset',
    });

    if (verifyEmailCode !== resetCode) {
      await expect(
        service.verifyCode({
          subject: TEST_USER_ID,
          purpose: 'password_reset',
          code: verifyEmailCode,
        }),
      ).rejects.toBeInstanceOf(OtpInvalidException);
    }

    await expect(
      service.verifyCode({
        subject: TEST_USER_ID,
        purpose: 'email_verification',
        code: verifyEmailCode,
      }),
    ).resolves.toBeUndefined();
  });

  it('translates Redis failures in RedisOtpStore into ServiceUnavailableException (503)', async () => {
    const offlineRedis = {
      set: () => Promise.reject(new Error('Redis connection refused')),
      eval: () => Promise.reject(new Error('Redis connection refused')),
    } as unknown as RedisClient;

    const brokenService = new OtpService(new RedisOtpStore(offlineRedis), {
      secret: TEST_OTP_SECRET,
    });

    await expect(
      brokenService.issueCode({ subject: TEST_USER_ID, purpose: 'email_verification' }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    await expect(
      brokenService.verifyCode({
        subject: TEST_USER_ID,
        purpose: 'email_verification',
        code: '123456',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
