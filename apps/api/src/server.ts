import { createApp } from '@/app';
import { createAppModule } from '@/app.module';
import { ConfigService, DB_SCHEMA, loadEnv, SERVICE_NAME } from '@/config';
import { createLogger, runServer } from '@repo/backend';
import { checkDatabase, createDb } from '@repo/backend/database';
import { startScheduler, type Scheduler } from '@repo/backend/jobs';
import { createRedis, redisRateLimitStore } from '@repo/backend/redis';

const env = loadEnv();
const config = new ConfigService(env);
const logger = createLogger(env, SERVICE_NAME);
const db = createDb(DB_SCHEMA, env);
const redis = createRedis(env, logger);

let jobs: ReturnType<typeof createAppModule>['jobs'] = [];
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
  app: () => {
    const api = createAppModule(
      config,
      db,
      redis,
      logger,
      redisRateLimitStore(redis, SERVICE_NAME, logger),
    );
    jobs = api.jobs;
    return createApp(config, logger, api);
  },
  stop: async () => {
    stopping = true;
    await scheduler?.stop();
    await Promise.all([redis.isOpen ? redis.close() : undefined, db.destroy()]);
  },
});

if (!stopping && config.app.jobsEnabled) {
  scheduler = startScheduler(jobs, logger);
}
