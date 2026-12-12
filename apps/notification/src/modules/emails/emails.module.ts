import type { Db } from '@repo/backend/database';
import type { Logger } from 'pino';
import type { Mailer } from '@/mail';
import { EmailsController } from './http/emails.controller';
import { EmailsRepository } from './model/emails.repository';
import { EmailsService } from './services/emails.service';

export type EmailsModuleDeps = {
  db: Db;
  mailer: Mailer;
  logger: Logger;
};

export function createEmailsModule({ db, mailer, logger }: EmailsModuleDeps) {
  const repository = new EmailsRepository(db);
  const service = new EmailsService(repository, mailer, logger);
  const controller = new EmailsController(service);

  return { repository, service, controller };
}
