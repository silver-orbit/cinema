import { createLogger, runServer } from '@repo/backend';
import { checkDatabase, createDb } from '@repo/backend/database';
import { createRedis, redisRateLimitStore } from '@repo/backend/redis';
import { createApp } from '@/app';
import { ConfigService, DB_SCHEMA, loadEnv, SERVICE_NAME } from '@/config';

const env = loadEnv();
const config = new ConfigService(env);
const logger = createLogger(env, SERVICE_NAME);
const db = createDb(DB_SCHEMA, env);
const redis = createRedis(env, logger);

await runServer({
  service: SERVICE_NAME,
  port: config.app.port,
  logger,
  start: async () => {
    await checkDatabase(db);
    await redis.connect();
  },
  app: () =>
    createApp({
      config,
      db,
      redis,
      logger,
      rateLimitStore: redisRateLimitStore(redis, SERVICE_NAME, logger),
    }),
  stop: async () => {
    await Promise.all([redis.isOpen ? redis.close() : undefined, db.destroy()]);
  },
});
