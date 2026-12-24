import type { Env } from './env';

export function createPaymentConfig(env: Env) {
  return Object.freeze({
    baseUrl: env.PAYMENT_URL,
    timeoutMs: env.PAYMENT_TIMEOUT_MS,
    qrEnabled: env.PAYMENT_QR_ENABLED,
    servicePrivateKey: env.SERVICE_PRIVATE_KEY,
  });
}

export type PaymentConfig = ReturnType<typeof createPaymentConfig>;
