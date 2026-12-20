import { FakeGateway } from './fakes/gateway';
import { paymentsEndpoint } from '@/http/payments.routes';
import { PaymentsController } from '@/http/payments.controller';
import { PaymentsRepository } from '@/model/payments.repository';
import { type PaymentGateway } from '@/services/payments.ports';
import { PaymentsService } from '@/services/payments.service';
import { generateKeyPairSync } from 'node:crypto';
import { createApp } from '@/app';
import { createLogger, createServiceTokenSigner } from '@repo/backend';
import { loadEnv, SERVICE_NAME } from '@/config';

import { createFakePaymentsRepository } from './fakes/payments.repository';

const apiKeys = generateKeyPairSync('ed25519');
export const TEST_API_SERVICE_PUBLIC_KEY = apiKeys.publicKey
  .export({ type: 'spki', format: 'der' })
  .toString('base64');
export const signAsApi = createServiceTokenSigner('api', apiKeys.privateKey);

export type TestAppDeps = {
  repository?: PaymentsRepository;
  gateway?: PaymentGateway;
};

export function createTestApp(overrides: Record<string, string> = {}, deps: TestAppDeps = {}) {
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://payment:payment@localhost:5432/cinema_test',
    API_SERVICE_PUBLIC_KEY: TEST_API_SERVICE_PUBLIC_KEY,
    PAYMENT_PROVIDER: 'mock',
    ...overrides,
  });
  const logger = createLogger(env, SERVICE_NAME);
  const repository = deps.repository ?? createFakePaymentsRepository();
  const gateway = deps.gateway ?? new FakeGateway();
  const service = new PaymentsService(repository, gateway, logger);
  const payments = new PaymentsController(service);

  return createApp({ env, logger, endpoints: [paymentsEndpoint(payments)] });
}
