import { RedisChatQuota } from '@/modules/ai';
import { createLogger, ServiceUnavailableException, TooManyRequestsException } from '@repo/backend';
import { createRedis } from '@repo/backend/redis';
import { TEST_REDIS_URL, testEnv } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const DAY = 24 * 60 * 60;
const TOTAL_KEY = 'api:ai:day:all';
const redis = createRedis({ REDIS_URL: TEST_REDIS_URL }, createLogger(testEnv(), 'api'));

describe('RedisChatQuota', () => {
  beforeAll(async () => void (await redis.connect()));
  afterAll(() => redis.close());
  beforeEach(async () => void (await redis.del(TOTAL_KEY)));

  const quotaOf = (limits = {}) =>
    new RedisChatQuota(redis, { perUser: 100, total: 1000, ...limits });
  const minuteKey = (user: string) => `api:ai:minute:${user}`;
  const dayKey = (user: string) => `api:ai:day:${user}`;
  const usedBy = async (user: string) => Number(await redis.get(dayKey(user)));

  it('counts questions and gives one back', async () => {
    const [quota, user] = [quotaOf(), randomUUID()];
    await quota.take(user);
    await quota.take(user);
    expect([await usedBy(user), await usedBy('all')]).toEqual([2, 2]);
    await quota.giveBack(user);
    expect([await usedBy(user), await usedBy('all')]).toEqual([1, 1]);
  });

  it('allows five questions a minute and says when to come back', async () => {
    const [quota, user] = [quotaOf(), randomUUID()];
    for (let i = 0; i < 5; i++) await quota.take(user);

    const error = await quota.take(user).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TooManyRequestsException);
    const { retryAfterSeconds } = error as TooManyRequestsException;
    expect(retryAfterSeconds).toBeGreaterThan(0);
    expect(retryAfterSeconds).toBeLessThanOrEqual(60);
    expect(await usedBy(user)).toBe(5);
  });

  it('stops one user at the daily limit without using up the total', async () => {
    const [quota, user] = [quotaOf({ perUser: 2, total: 3 }), randomUUID()];
    await quota.take(user);
    await quota.take(user);
    for (let i = 0; i < 3; i++) {
      await expect(quota.take(user)).rejects.toBeInstanceOf(TooManyRequestsException);
    }

    await expect(quota.take(randomUUID())).resolves.toBeUndefined();
    await expect(quota.take(randomUUID())).rejects.toBeInstanceOf(TooManyRequestsException);
  });

  it('does not charge a user who is stopped by the total', async () => {
    const [quota, user] = [quotaOf({ total: 1 }), randomUUID()];
    await quota.take(randomUUID());
    await expect(quota.take(user)).rejects.toBeInstanceOf(TooManyRequestsException);
    expect([await usedBy(user), await usedBy('all')]).toEqual([0, 1]);
  });

  it('never lets two questions share the last place', async () => {
    const [quota, user] = [quotaOf({ perUser: 1 }), randomUUID()];
    const results = await Promise.allSettled([quota.take(user), quota.take(user)]);
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
  });

  it('expires every counter', async () => {
    const [quota, user] = [quotaOf(), randomUUID()];
    await quota.take(user);
    for (const key of [minuteKey(user), dayKey(user), TOTAL_KEY]) {
      expect(await redis.ttl(key)).toBeGreaterThan(0);
    }
  });

  it('does not extend the day with every question', async () => {
    const [quota, user] = [quotaOf(), randomUUID()];
    await quota.take(user);
    await redis.expire(dayKey(user), 100);
    await quota.take(user);
    expect(await redis.ttl(dayKey(user))).toBeLessThanOrEqual(100);
  });

  it('gives back after the counter expired without leaving one that never does', async () => {
    const [quota, user] = [quotaOf(), randomUUID()];
    await quota.giveBack(user);
    expect(await usedBy(user)).toBe(0);
    expect(await redis.ttl(dayKey(user))).toBeGreaterThan(DAY - 10);
  });

  it('refuses questions when Redis is down', async () => {
    const down = createRedis({ REDIS_URL: 'redis://127.0.0.1:1' }, createLogger(testEnv(), 'api'));
    const quota = new RedisChatQuota(down, { perUser: 100, total: 1000 });
    await expect(quota.take(randomUUID())).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
