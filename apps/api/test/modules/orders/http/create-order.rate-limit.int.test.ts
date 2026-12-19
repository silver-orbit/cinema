import { randomUUID } from 'node:crypto';
import { createLogger } from '@repo/backend';
import { createRedis, redisRateLimitStore } from '@repo/backend/redis';
import request from 'supertest';
import { afterAll, beforeAll, it } from 'vitest';
import { newGuestSession } from '@/modules/orders/services/order-identity';
import { guestCookie } from '@test/support/factories/orders';
import { createTestApp, TEST_REDIS_URL, testEnv } from '@test/support/helpers';

const logger = createLogger(testEnv(), 'test');
const redis = createRedis({ REDIS_URL: TEST_REDIS_URL }, logger);
const prefix = 'test-' + randomUUID();
const origin = 'https://web.example';
const options = {
  env: { CORS_ORIGINS: origin, TRUST_PROXY: '1' },
  rateLimitStore: redisRateLimitStore(redis, prefix, logger),
};
const apps = [createTestApp(options), createTestApp(options)];

beforeAll(async () => {
  await redis.connect();
});
afterAll(async () => {
  if (redis.isReady) {
    const keys = await redis.keys(prefix + ':rl:*');
    if (keys.length) await redis.del(keys);
    await redis.close();
  } else if (redis.isOpen) redis.destroy();
});

function post(i: number, ip: string, path = '') {
  return request(apps[i % 2])
    .post('/api/v1/orders' + path)
    .set('origin', origin)
    .set('x-forwarded-for', ip);
}
it('shares the five-attempt owner budget across IPs and servers', async () => {
  const cookie = guestCookie(newGuestSession());
  // Missing payload fails validation after rate limiting, before reaching PostgreSQL.
  for (let i = 0; i < 6; i++) {
    await post(i, '203.0.113.' + (i + 1))
      .set('cookie', cookie)
      .expect(i === 5 ? 429 : 400);
  }
});
it('caps order creation and guest initialization separately at ten per IP', async () => {
  for (let i = 0; i < 11; i++) {
    await post(i, '203.0.113.30', '/guest-session').expect(i === 10 ? 429 : 204);
    await post(i, '203.0.113.30')
      .set('cookie', guestCookie(newGuestSession()))
      .expect(i === 10 ? 429 : 400);
  }
});
