import { startScheduler, type Scheduler } from '@repo/backend/jobs';
import { createOrderExpirationJob } from '@/jobs/order-expiration.job';
import { OrderExpirationService, OrdersRepository } from '@/modules/orders';
import { ExpirationScreeningsReader } from '@/modules/showtimes';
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

let scheduler: Scheduler | undefined;
let stopping = false;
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
    stopping = true;
    await scheduler?.stop();
    await Promise.all([redis.isOpen ? redis.close() : undefined, db.destroy()]);
  },
});

if (!stopping && config.app.jobsEnabled) {
  const expiration = new OrderExpirationService(
    db,
    new OrdersRepository(db),
    new ExpirationScreeningsReader(),
  );
  scheduler = startScheduler(
    [createOrderExpirationJob(expiration, config.app.expiration, logger)],
    logger,
  );
}
