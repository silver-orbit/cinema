import { createLogger, runServer } from '@repo/backend';
import { checkDatabase, createDb } from '@repo/backend/database';
import { createApp } from '@/app';
import { createAppModule } from '@/app.module';
import { DB_SCHEMA, loadEnv, SERVICE_NAME } from '@/config';

const env = loadEnv();
const logger = createLogger(env, SERVICE_NAME);
const db = createDb(DB_SCHEMA, env);
const application = createAppModule({ db, env, logger });
await runServer({
  service: SERVICE_NAME,
  port: env.PORT,
  logger,
  start: () => checkDatabase(db),
  app: () =>
    createApp({
      env,
      logger,
      endpoints: application.endpoints,
      webhooks: application.webhooks,
    }),
  stop: () => db.destroy(),
});
