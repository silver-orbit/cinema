import { createLogger, runServer } from '@repo/backend';
import { checkDatabase, createDb } from '@repo/backend/database';
import { createRedis } from '@repo/backend/redis';
import { createApp } from '@/app';
import { DB_SCHEMA, loadEnv, SERVICE_NAME } from '@/config';

const env = loadEnv();
const logger = createLogger(env, SERVICE_NAME);
const db = createDb(DB_SCHEMA, env);
const redis = createRedis(env, logger);

await runServer({
  service: SERVICE_NAME,
  port: env.PORT,
  logger,
  start: async () => {
    await checkDatabase(db);
    await redis.connect();
  },
  app: () => createApp({ env, db, logger, redis }),
  stop: async () => {
    await Promise.all([redis.isOpen ? redis.close() : undefined, db.destroy()]);
  },
});
