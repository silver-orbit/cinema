import { generateKeyPairSync } from 'node:crypto';
import { createApp } from '@/app';
import { createLogger, createServiceTokenSigner } from '@repo/backend';
import { loadEnv, SERVICE_NAME } from '@/config';
import type { Mailer } from '@/mail';
import { EmailsController, EmailsService, type EmailsRepositoryPort } from '@/modules/emails';
import { createFakeEmailsRepository } from './fakes/emails.repository';
import { createFakeMailer } from './fakes/mailer';

const apiKeys = generateKeyPairSync('ed25519');
export const signAsApi = createServiceTokenSigner('api', apiKeys.privateKey);

export type TestAppOptions = {
  overrides?: Record<string, string>;
  repository?: EmailsRepositoryPort;
  mailer?: Mailer;
};

export function createTestApp(
  overrides: Record<string, string> = {},
  deps: Pick<TestAppOptions, 'repository' | 'mailer'> = {},
) {
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://notification:notification@localhost:5432/cinema_test',
    API_SERVICE_PUBLIC_KEY: apiKeys.publicKey
      .export({ type: 'spki', format: 'der' })
      .toString('base64'),
    ...overrides,
  });
  const logger = createLogger(env, SERVICE_NAME);
  const repository = deps.repository ?? createFakeEmailsRepository();
  const mailer = deps.mailer ?? createFakeMailer();
  const service = new EmailsService(repository, mailer, logger);
  const emails = new EmailsController(service);

  return createApp({ env, logger, emails });
}
