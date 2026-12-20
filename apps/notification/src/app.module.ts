import type { Db } from '@repo/backend/database';
import type { Endpoint } from '@repo/backend/internal-http';
import type { JobDefinition } from '@repo/backend/jobs';
import type { Logger } from 'pino';
import { EmailsController } from './http/emails.controller';
import { emailsEndpoint } from './http/emails.routes';
import { createRetryOutboxJob } from './jobs/retry-outbox.job';
import type { Mailer } from './mail';
import { EmailsRepository } from './model/emails.repository';
import { EmailsService } from './services/emails.service';

export type AppModuleDeps = { db: Db; mailer: Mailer; logger: Logger };
export type AppModule = { endpoints: Endpoint[]; jobs: JobDefinition[] };
export function createAppModule({ db, mailer, logger }: AppModuleDeps): AppModule {
  const service = new EmailsService(new EmailsRepository(db), mailer, logger);
  return {
    endpoints: [emailsEndpoint(new EmailsController(service))],
    jobs: [createRetryOutboxJob(service)],
  };
}
