import type { CallbackKeys } from '@repo/backend';
import type { Env } from './env';

export const INTERNAL_PAYMENT_EVENTS_PATH = '/internal/payment-events';

export type CallbackConfig = {
  readonly url: string;
  readonly keys: CallbackKeys;
  readonly timeoutMs: number;
  readonly intervalMs: number;
  readonly leaseSeconds: number;
  readonly workerConcurrency: number;
  readonly maxClaimsPerWorker: number;
};

export function buildCallbackUrl(coreBaseUrl: string): string {
  const parsed = new URL(coreBaseUrl);
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error(
      'Callback URL must not contain credentials, query parameters, or URL fragments',
    );
  }
  parsed.pathname = parsed.pathname.replace(/\/+$/, '') + INTERNAL_PAYMENT_EVENTS_PATH;
  return parsed.toString();
}

export function resolveCallbackConfig(env: Env): CallbackConfig | null {
  if (!env.PAYMENT_CALLBACK_KEY || !env.PAYMENT_CALLBACK_SECRET) {
    return null;
  }

  return {
    url: buildCallbackUrl(env.CORE_URL),
    keys: {
      apiKey: env.PAYMENT_CALLBACK_KEY,
      secret: env.PAYMENT_CALLBACK_SECRET,
    },
    timeoutMs: env.PAYMENT_CALLBACK_TIMEOUT_MS,
    intervalMs: env.PAYMENT_RELAY_INTERVAL_MS,
    leaseSeconds: env.PAYMENT_RELAY_LEASE_SECONDS,
    workerConcurrency: 4,
    maxClaimsPerWorker: 5,
  };
}
