import { createApp } from '@/app';
import { createLogger } from '@repo/backend';
import { DB_SCHEMA, loadEnv, SERVICE_NAME } from '@/config';
import { createDb } from '@repo/backend/database';

export function createTestApp(overrides: Record<string, string> = {}) {
  const env = loadEnv({
    NODE_ENV: 'test',
    REDIS_URL: 'redis://localhost:6379',
    DATABASE_URL: 'postgres://api:api@localhost:5432/cinema_test',
    ...overrides,
  });
  // Knex connects lazily, so tests that never reach the database run without Postgres.
  return createApp({ env, db: createDb(DB_SCHEMA, env), logger: createLogger(env, SERVICE_NAME) });
}
