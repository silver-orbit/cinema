import { createApp } from '@/app';
import { createAppModule } from '@/app.module';
import { AccessTokenService } from '@/common/auth';
import { ConfigService, DB_SCHEMA, loadEnv, SERVICE_NAME, type Env } from '@/config';
import { createLogger, type RateLimitStore } from '@repo/backend';
import { createDb, type Db } from '@repo/backend/database';
import { createRedis, type RedisClient } from '@repo/backend/redis';
import { isCinemaRole, type Role } from '@repo/contracts';
import type { Express } from 'express';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Logger } from 'pino';
import { afterAll } from 'vitest';

export const TEST_JWT_SECRET = 'test-only-jwt-key-with-at-least-32-characters';
export const TEST_OTP_SECRET = 'test-only-otp-key-with-at-least-32-characters';
export const TEST_REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379';
export const TEST_USER_ID = '00000000-0000-4000-8000-0000000000aa';

const servicePrivateKey = generateKeyPairSync('ed25519')
  .privateKey.export({ type: 'pkcs8', format: 'der' })
  .toString('base64');

export function testEnv(overrides: Record<string, string> = {}): Env {
  return loadEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://api:api@localhost:5432/cinema',
    REDIS_URL: TEST_REDIS_URL,
    JWT_SECRET: TEST_JWT_SECRET,
    AUTH_OTP_SECRET: TEST_OTP_SECRET,
    SERVICE_PRIVATE_KEY: servicePrivateKey,
    ...overrides,
  });
}

export function testConfig(): ConfigService {
  return new ConfigService(testEnv());
}

/** Knex and Redis connect lazily, so tests that never query run without Postgres or Redis. */
export function createTestApp({
  env = {},
  db,
  redis,
  logger,
  rateLimitStore,
}: {
  env?: Record<string, string>;
  db?: Db;
  redis?: RedisClient;
  logger?: Logger;
  rateLimitStore?: RateLimitStore;
} = {}) {
  const parsedEnv = testEnv(env);
  const resolvedLogger = logger ?? createLogger(parsedEnv, SERVICE_NAME);
  const config = new ConfigService(parsedEnv);
  return createApp(
    config,
    resolvedLogger,
    createAppModule(
      config,
      db ?? createDb(DB_SCHEMA, parsedEnv),
      redis ?? createRedis(parsedEnv, resolvedLogger),
      resolvedLogger,
      rateLimitStore,
    ),
  );
}

export async function bearer(role: Role, userId = TEST_USER_ID): Promise<string> {
  const token = await new AccessTokenService(testConfig().auth.jwt).issue({
    userId,
    sessionId: randomUUID(),
    cinemaId: isCinemaRole(role) ? randomUUID() : undefined,
    role,
  });
  return `Bearer ${token}`;
}

/** Serves `app` on a free local port until the test file ends; returns its origin URL. */
export async function serve(app: Express): Promise<string> {
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  afterAll(() => {
    server.close();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

export async function adminBearer(db: Db, userId: string) {
  const sessionId = randomUUID();
  const later = new Date(Date.now() + 600000);
  await db('auth_sessions').insert({
    id: sessionId,
    user_id: userId,
    remember: false,
    last_refreshed_at: new Date(),
    idle_expires_at: later,
    absolute_expires_at: later,
  });
  const token = await new AccessTokenService(testConfig().auth.jwt).issue({
    userId,
    sessionId,
    role: 'admin',
  });
  return 'Bearer ' + token;
}
