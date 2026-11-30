import { createApp } from './app';
import { createLogger } from '@repo/backend';
import { DB_SCHEMA, loadEnv, SERVICE_NAME } from './config';
import { createDb } from '@repo/backend/database';

const env = loadEnv();
const logger = createLogger(env, SERVICE_NAME);
const db = createDb(DB_SCHEMA, env);

const server = createApp({ env, db, logger }).listen(env.PORT, () => {
  logger.info(`${SERVICE_NAME} listening on port ${env.PORT}`);
});

function shutdown() {
  server.close(() => {
    void db.destroy().finally(() => process.exit(0));
  });
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
