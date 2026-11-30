import { createApp } from '@/app';
import { createLogger } from '@repo/backend';
import { loadEnv, SERVICE_NAME } from '@/config';

export function createTestApp(overrides: Record<string, string> = {}) {
  const env = loadEnv({ NODE_ENV: 'test', ...overrides });
  return createApp({ env, logger: createLogger(env, SERVICE_NAME) });
}
