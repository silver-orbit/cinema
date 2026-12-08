import { generateKeyPairSync } from 'node:crypto';
import { createApp } from '@/app';
import { createLogger, createServiceTokenSigner } from '@repo/backend';
import { loadEnv, SERVICE_NAME } from '@/config';

const apiKeys = generateKeyPairSync('ed25519');
export const signAsApi = createServiceTokenSigner('api', apiKeys.privateKey);

export function createTestApp(overrides: Record<string, string> = {}) {
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://notification:notification@localhost:5432/cinema_test',
    API_SERVICE_PUBLIC_KEY: apiKeys.publicKey
      .export({ type: 'spki', format: 'der' })
      .toString('base64'),
    ...overrides,
  });
  return createApp({ env, logger: createLogger(env, SERVICE_NAME) });
}
