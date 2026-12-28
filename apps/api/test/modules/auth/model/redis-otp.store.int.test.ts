import { randomUUID } from 'node:crypto';
import { createLogger, ServiceUnavailableException } from '@repo/backend';
import { createRedis } from '@repo/backend/redis';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AUTH_ERROR_CODE,
  OtpAttemptsExceededException,
  OtpInvalidException,
  OtpResendTooSoonException,
} from '@/modules/auth/auth.errors';
import { OTP_PURPOSES, type OtpPurpose } from '@/modules/auth/model/otp.model';
import { RedisOtpStore } from '@/modules/auth/model/redis-otp.store';
import {
  hashOtpCode,
  OTP_COOLDOWN_SECONDS,
  OTP_TTL_SECONDS,
  OtpService,
} from '@/modules/auth/services/otp.service';
import { TEST_OTP_SECRET, TEST_REDIS_URL, testEnv } from '@test/support/helpers';

function wrongCode(actual: string): string {
  return actual === '000000' ? '999999' : '000000';
}

describe('OTP store in Redis', () => {
  const logger = createLogger(testEnv(), 'test');
  const redis = createRedis({ REDIS_URL: TEST_REDIS_URL }, logger);
  let userId: string;
  let service: OtpService;

  beforeAll(async () => {
    await redis.connect();
  });

  beforeEach(() => {
    userId = randomUUID();
    service = new OtpService(new RedisOtpStore(redis), { secret: TEST_OTP_SECRET });
  });

  afterEach(async () => {
    if (!redis.isReady) return;
    const keys = OTP_PURPOSES.flatMap((purpose: OtpPurpose) => [
      `api:otp:${purpose}:${userId}`,
      `api:otp:cooldown:${purpose}:${userId}`,
    ]);
    await redis.del(keys);
  });

  afterAll(async () => {
    if (redis.isReady) await redis.close();
    else if (redis.isOpen) redis.destroy();
  });

  it('stores only the HMAC hash, attempts, target and TTLs in Redis and consumes on valid verify', async () => {
    const code = await service.issueCode({
      subject: userId,
      purpose: 'email_change',
      target: 'new@cinema.local',
    });

    const otpKey = `api:otp:email_change:${userId}`;
    const cooldownKey = `api:otp:cooldown:email_change:${userId}`;

    const hash = await redis.hGetAll(otpKey);
    expect(hash).toEqual({
      codeHash: hashOtpCode(code, TEST_OTP_SECRET),
      attempts: '0',
      target: 'new@cinema.local',
    });
    expect(Object.values(hash)).not.toContain(code);

    const otpTtl = await redis.ttl(otpKey);
    const cooldownTtl = await redis.ttl(cooldownKey);
    expect(otpTtl).toBeGreaterThan(0);
    expect(otpTtl).toBeLessThanOrEqual(OTP_TTL_SECONDS);
    expect(cooldownTtl).toBeGreaterThan(0);
    expect(cooldownTtl).toBeLessThanOrEqual(OTP_COOLDOWN_SECONDS);

    await expect(
      service.verifyCode({ subject: userId, purpose: 'email_change', code }),
    ).resolves.toBe('new@cinema.local');
    expect(await redis.exists(otpKey)).toBe(0);
  });

  it('enforces cooldown with retryAfterSeconds from TTL and cleanly overwrites old code on reissue', async () => {
    const firstCode = await service.issueCode({
      subject: userId,
      purpose: 'email_change',
      target: 'first@cinema.local',
    });

    await expect(
      service.issueCode({
        subject: userId,
        purpose: 'email_change',
        target: 'second@cinema.local',
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof OtpResendTooSoonException &&
        err.code === AUTH_ERROR_CODE.OTP_RESEND_TOO_SOON &&
        typeof err.retryAfterSeconds === 'number' &&
        err.retryAfterSeconds > 0 &&
        err.retryAfterSeconds <= OTP_COOLDOWN_SECONDS
      );
    });

    // Simulate cooldown expiry by removing the cooldown key, then reissue without target.
    await redis.del(`api:otp:cooldown:email_change:${userId}`);
    let secondCode = await service.issueCode({
      subject: userId,
      purpose: 'email_change',
    });
    while (secondCode === firstCode) {
      await redis.del(`api:otp:cooldown:email_change:${userId}`);
      secondCode = await service.issueCode({ subject: userId, purpose: 'email_change' });
    }

    const hash = await redis.hGetAll(`api:otp:email_change:${userId}`);
    expect(hash).toEqual({
      codeHash: hashOtpCode(secondCode, TEST_OTP_SECRET),
      attempts: '0',
    });

    await expect(
      service.verifyCode({ subject: userId, purpose: 'email_change', code: firstCode }),
    ).rejects.toBeInstanceOf(OtpInvalidException);

    await expect(
      service.verifyCode({ subject: userId, purpose: 'email_change', code: secondCode }),
    ).resolves.toBeUndefined();
  });

  it('holds the cooldown without replacing a code that is still valid', async () => {
    const code = await service.issueCode({ subject: userId, purpose: 'booking_lookup' });
    await redis.del(`api:otp:cooldown:booking_lookup:${userId}`);

    await service.holdCooldown({ subject: userId, purpose: 'booking_lookup' });
    await expect(
      service.holdCooldown({ subject: userId, purpose: 'booking_lookup' }),
    ).rejects.toThrow(OtpResendTooSoonException);
    await expect(service.issueCode({ subject: userId, purpose: 'booking_lookup' })).rejects.toThrow(
      OtpResendTooSoonException,
    );
    expect(
      await service.verifyCode({ subject: userId, purpose: 'booking_lookup', code }),
    ).toBeUndefined();
  });

  it('increments attempts atomically and deletes the key on the 5th wrong attempt', async () => {
    const code = await service.issueCode({
      subject: userId,
      purpose: 'email_verification',
    });
    const bad = wrongCode(code);
    const otpKey = `api:otp:email_verification:${userId}`;

    for (let attempt = 1; attempt <= 4; attempt++) {
      await expect(
        service.verifyCode({ subject: userId, purpose: 'email_verification', code: bad }),
      ).rejects.toBeInstanceOf(OtpInvalidException);
      expect(await redis.hGet(otpKey, 'attempts')).toBe(String(attempt));
    }

    await expect(
      service.verifyCode({ subject: userId, purpose: 'email_verification', code: bad }),
    ).rejects.toBeInstanceOf(OtpAttemptsExceededException);
    expect(await redis.exists(otpKey)).toBe(0);

    await expect(
      service.verifyCode({ subject: userId, purpose: 'email_verification', code }),
    ).rejects.toBeInstanceOf(OtpInvalidException);
  });

  it('allows only one of two concurrent verifications with the valid code to succeed', async () => {
    const code = await service.issueCode({
      subject: userId,
      purpose: 'password_reset',
    });

    const results = await Promise.allSettled([
      service.verifyCode({ subject: userId, purpose: 'password_reset', code }),
      service.verifyCode({ subject: userId, purpose: 'password_reset', code }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toBeInstanceOf(OtpInvalidException);
  });

  it('throws ServiceUnavailableException (503) when Redis is unavailable', async () => {
    const offlineRedis = createRedis({ REDIS_URL: TEST_REDIS_URL }, logger);
    const offlineService = new OtpService(new RedisOtpStore(offlineRedis), {
      secret: TEST_OTP_SECRET,
    });

    await expect(
      offlineService.issueCode({ subject: userId, purpose: 'email_verification' }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    await expect(
      offlineService.verifyCode({ subject: userId, purpose: 'email_verification', code: '123456' }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
