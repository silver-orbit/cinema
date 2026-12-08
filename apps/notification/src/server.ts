import { createLogger, runServer } from '@repo/backend';
import { checkDatabase, createDb } from '@repo/backend/database';
import { createApp } from '@/app';
import { DB_SCHEMA, loadEnv, SERVICE_NAME } from '@/config';
import { createRetryOutboxJob, startScheduler, type Scheduler } from '@/jobs';
import { createMailer } from '@/mail';
import { createEmailsModule } from '@/modules/emails';

const env = loadEnv();
const logger = createLogger(env, SERVICE_NAME);
const db = createDb(DB_SCHEMA, env);
const mailer = createMailer(env);
const emails = createEmailsModule({ db, mailer, logger });

let scheduler: Scheduler | undefined;
let stopping = false;

await runServer({
  service: SERVICE_NAME,
  port: env.PORT,
  logger,
  start: () => checkDatabase(db),
  app: () => createApp({ env, logger, emails: emails.controller }),
  stop: async () => {
    stopping = true;
    await scheduler?.stop();
    await db.destroy();
  },
});

if (!stopping && env.JOBS_ENABLED && env.NODE_ENV !== 'test') {
  scheduler = startScheduler([createRetryOutboxJob(emails.service)], logger);
}
