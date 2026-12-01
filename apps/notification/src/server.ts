import { createApp } from './app';
import { createLogger } from '@repo/backend';
import { loadEnv, SERVICE_NAME } from './config';

const env = loadEnv();
const logger = createLogger(env, SERVICE_NAME);

const server = createApp({ env, logger }).listen(env.PORT, () => {
  logger.info(`${SERVICE_NAME} listening on port ${env.PORT}`);
});

function shutdown() {
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
