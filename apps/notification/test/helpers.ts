import { generateKeyPairSync } from 'node:crypto';
import { createApp } from '@/app';
import { createLogger, createServiceTokenSigner } from '@repo/backend';
import { loadEnv, SERVICE_NAME } from '@/config';
import type { Mailer } from '@/mail';
import { EmailsController } from '@/http/emails.controller';
import { EmailsService } from '@/services/emails.service';
import type { EmailsRepository } from '@/model/emails.repository';
import { emailsEndpoint } from '@/http/emails.routes';
import { createFakeEmailsRepository } from './fakes/emails.repository';
import { createFakeMailer } from './fakes/mailer';

const apiKeys = generateKeyPairSync('ed25519');
export const apiPublicKey = apiKeys.publicKey
  .export({ type: 'spki', format: 'der' })
  .toString('base64');
export const signAsApi = createServiceTokenSigner('api', apiKeys.privateKey);

export type TestAppOptions = {
  overrides?: Record<string, string>;
  repository?: EmailsRepository;
  mailer?: Mailer;
};

export function createTestApp(
  overrides: Record<string, string> = {},
  deps: Pick<TestAppOptions, 'repository' | 'mailer'> = {},
) {
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://notification:notification@localhost:5432/cinema_test',
    API_SERVICE_PUBLIC_KEY: apiPublicKey,
    ...overrides,
  });
  const logger = createLogger(env, SERVICE_NAME);
  const repository = deps.repository ?? createFakeEmailsRepository();
  const mailer = deps.mailer ?? createFakeMailer();
  const service = new EmailsService(repository, mailer, logger);
  const emails = new EmailsController(service);

  return createApp({ env, logger, endpoints: [emailsEndpoint(emails)] });
}
