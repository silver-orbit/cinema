import { createLogger, runServer } from '@repo/backend';
import { checkDatabase, createDb } from '@repo/backend/database';
import { createApp } from '@/app';
import { DB_SCHEMA, loadEnv, SERVICE_NAME } from '@/config';
import { createPaymentsModule } from '@/modules/payments';
import { createPayosGateway } from '@/payos';

const env = loadEnv();
const logger = createLogger(env, SERVICE_NAME);
const db = createDb(DB_SCHEMA, env);
const gateway = createPayosGateway(env);
const payments = createPaymentsModule({
  db,
  gateway,
  config: {
    returnUrl: env.PAYOS_RETURN_URL,
    cancelUrl: env.PAYOS_CANCEL_URL,
  },
  logger,
});

await runServer({
  service: SERVICE_NAME,
  port: env.PORT,
  logger,
  start: () => checkDatabase(db),
  app: () => createApp({ env, logger, payments: payments.controller }),
  stop: () => db.destroy(),
});
