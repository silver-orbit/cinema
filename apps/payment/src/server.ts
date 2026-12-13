import { createLogger, runServer } from '@repo/backend';
import { checkDatabase, createDb } from '@repo/backend/database';
import { createApp } from '@/app';
import { DB_SCHEMA, loadEnv, SERVICE_NAME } from '@/config';

const env = loadEnv();
const logger = createLogger(env, SERVICE_NAME);
const db = createDb(DB_SCHEMA, env);

await runServer({
  service: SERVICE_NAME,
  port: env.PORT,
  logger,
  start: () => checkDatabase(db),
  app: () => createApp({ env, logger }),
  stop: () => db.destroy(),
});
