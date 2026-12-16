import { generateKeyPairSync } from 'node:crypto';
import { createApp } from '@/app';
import { createLogger, createServiceTokenSigner } from '@repo/backend';
import { loadEnv, SERVICE_NAME } from '@/config';

const apiKeys = generateKeyPairSync('ed25519');
export const TEST_API_SERVICE_PUBLIC_KEY = apiKeys.publicKey
  .export({ type: 'spki', format: 'der' })
  .toString('base64');
export const signAsApi = createServiceTokenSigner('api', apiKeys.privateKey);

export function createTestApp(overrides: Record<string, string> = {}) {
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://payment:payment@localhost:5432/cinema_test',
    API_SERVICE_PUBLIC_KEY: TEST_API_SERVICE_PUBLIC_KEY,
    PAYOS_ADAPTER: 'fake',
    PAYOS_RETURN_URL: 'http://localhost:5173/checkout/return',
    PAYOS_CANCEL_URL: 'http://localhost:5173/checkout/cancel',
    ...overrides,
  });
  return createApp({ env, logger: createLogger(env, SERVICE_NAME) });
}
