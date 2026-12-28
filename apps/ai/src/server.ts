import { createLogger, runServer } from '@repo/backend';
import { checkDatabase, createDb } from '@repo/backend/database';
import { createModel } from '@/agent';
import { createApp } from '@/app';
import { createAppModule } from '@/app.module';
import { CatalogClient } from '@/clients/catalog.client';
import { ConversationsRepository } from '@/model';
import { DB_SCHEMA, loadEnv, SERVICE_NAME } from '@/config';

const env = loadEnv();
const logger = createLogger(env, SERVICE_NAME);
const db = createDb(DB_SCHEMA, env);
const endpoints = createAppModule({
  model: createModel(env),
  catalog: new CatalogClient(env.CORE_URL),
  clock: () => new Date(),
  conversations: new ConversationsRepository(db),
});

await runServer({
  service: SERVICE_NAME,
  port: env.PORT,
  logger,
  start: () => checkDatabase(db),
  app: () => createApp({ env, logger, endpoints }),
  stop: () => db.destroy(),
});
