import type { Env } from './env';

export function createNotificationConfig(env: Env) {
  return Object.freeze({
    baseUrl: env.NOTIFICATION_URL,
    timeoutMs: env.NOTIFICATION_TIMEOUT_MS,
    servicePrivateKey: env.SERVICE_PRIVATE_KEY,
  });
}

export type NotificationConfig = ReturnType<typeof createNotificationConfig>;
