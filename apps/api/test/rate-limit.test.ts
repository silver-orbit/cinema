import { createHash, randomBytes } from 'node:crypto';
import { createLogger } from '@repo/backend';
import { createRedis, redisRateLimitStore } from '@repo/backend/redis';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, TEST_REDIS_URL, testEnv } from './helpers';

describe('login rate limits in Redis', () => {
  const logger = createLogger(testEnv(), 'test');
  const redis = createRedis({ REDIS_URL: TEST_REDIS_URL }, logger);
  let prefix: string;
  let instances: ReturnType<typeof createTestApp>[];

  beforeAll(async () => {
    await redis.connect();
  });

  beforeEach(() => {
    prefix = `test-${randomBytes(8).toString('hex')}`;
    const rateLimitStore = redisRateLimitStore(redis, prefix, logger);
    const options = { env: { TRUST_PROXY: '1' }, rateLimitStore };
    instances = [createTestApp(options), createTestApp(options)];
  });

  afterEach(async () => {
    if (!redis.isReady) return;
    const keys = await redis.keys(`${prefix}:rl:*`);
    if (keys.length > 0) await redis.del(keys);
  });

  afterAll(async () => {
    if (redis.isReady) await redis.close();
    else if (redis.isOpen) redis.destroy();
  });

  // Omitting the password exercises the limiter before validation without touching Postgres.
  function attempt(instance: number, email: string, ip = '203.0.113.1') {
    return request(instances[instance])
      .post('/api/v1/auth/login')
      .set('x-forwarded-for', ip)
      .send({ email });
  }

  it('shares a normalized email and IP bucket across instances', async () => {
    for (let i = 0; i < 5; i++) {
      const email = i % 2 ? '  AN@example.com ' : 'an@example.com';
      expect((await attempt(i % 2, email)).status).toBe(400);
    }

    const blocked = await attempt(1, 'an@example.com');
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('TOO_MANY_REQUESTS');
    expect(blocked.headers['cache-control']).toBe('no-store');
    expect((await attempt(1, 'an@example.com', '203.0.113.2')).status).toBe(400);

    const digest = createHash('sha256').update('an@example.com').digest('hex');
    expect((await redis.keys(`${prefix}:rl:login-email:*`)).sort()).toEqual([
      `${prefix}:rl:login-email:${digest}:203.0.113.1`,
      `${prefix}:rl:login-email:${digest}:203.0.113.2`,
    ]);
  });

  it('limits one IP across different email addresses', async () => {
    for (let i = 0; i < 20; i++) {
      expect((await attempt(i % 2, `person${i}@example.com`)).status).toBe(400);
    }
    expect((await attempt(1, 'different@example.com')).status).toBe(429);
    expect((await attempt(1, 'different@example.com', '203.0.113.2')).status).toBe(400);
  });
});
