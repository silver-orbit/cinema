import { createMailer } from '@/mail';
import { createLogger, runServer } from '@repo/backend';
import { checkDatabase, createDb } from '@repo/backend/database';
import { createApp } from '@/app';
import { createAppModule } from '@/app.module';
import { DB_SCHEMA, loadEnv, SERVICE_NAME } from '@/config';
import { startScheduler, type Scheduler } from '@repo/backend/jobs';

const env = loadEnv();
const logger = createLogger(env, SERVICE_NAME);
const db = createDb(DB_SCHEMA, env);
const application = createAppModule({ db, mailer: createMailer(env), logger });
let scheduler: Scheduler | undefined;
let stopping = false;

await runServer({
  service: SERVICE_NAME,
  port: env.PORT,
  logger,
  start: () => checkDatabase(db),
  app: () => createApp({ env, logger, endpoints: application.endpoints }),
  stop: async () => {
    stopping = true;
    await scheduler?.stop();
    await db.destroy();
  },
});

if (!stopping && env.JOBS_ENABLED && env.NODE_ENV !== 'test') {
  scheduler = startScheduler(application.jobs, logger);
}
