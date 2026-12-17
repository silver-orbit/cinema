import { generateKeyPairSync } from 'node:crypto';
import { createApp } from '@/app';
import { createLogger, createServiceTokenSigner } from '@repo/backend';
import { loadEnv, SERVICE_NAME } from '@/config';
import {
  PaymentsController,
  PaymentsService,
  type PaymentsRepositoryPort,
} from '@/modules/payments';
import { createPayosGateway, type PayosGateway } from '@/payos';
import { createFakePaymentsRepository } from './fakes/payments.repository';

const apiKeys = generateKeyPairSync('ed25519');
export const TEST_API_SERVICE_PUBLIC_KEY = apiKeys.publicKey
  .export({ type: 'spki', format: 'der' })
  .toString('base64');
export const signAsApi = createServiceTokenSigner('api', apiKeys.privateKey);

export type TestAppDeps = {
  repository?: PaymentsRepositoryPort;
  gateway?: PayosGateway;
};

export function createTestApp(overrides: Record<string, string> = {}, deps: TestAppDeps = {}) {
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://payment:payment@localhost:5432/cinema_test',
    API_SERVICE_PUBLIC_KEY: TEST_API_SERVICE_PUBLIC_KEY,
    PAYOS_ADAPTER: 'fake',
    PAYOS_RETURN_URL: 'http://localhost:5173/checkout/return',
    PAYOS_CANCEL_URL: 'http://localhost:5173/checkout/cancel',
    ...overrides,
  });
  const logger = createLogger(env, SERVICE_NAME);
  const repository = deps.repository ?? createFakePaymentsRepository();
  const gateway = deps.gateway ?? createPayosGateway(env);
  const service = new PaymentsService(
    repository,
    gateway,
    {
      returnUrl: env.PAYOS_RETURN_URL,
      cancelUrl: env.PAYOS_CANCEL_URL,
    },
    logger,
  );
  const payments = new PaymentsController(service);

  return createApp({ env, logger, payments });
}
