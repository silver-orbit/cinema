import type { Env } from '@/config';
import { FakePayosAdapter } from './payos.fake-adapter';
import { PayosHttpAdapter } from './payos.http-adapter';
import { PayosGatewayError, type PayosGateway } from './payos.types';

export function createPayosGateway(env: Env): PayosGateway {
  if (env.PAYOS_ADAPTER === 'fake') {
    return new FakePayosAdapter({ checkoutBaseUrl: env.PAYOS_CHECKOUT_BASE_URL });
  }

  if (!env.PAYOS_CLIENT_ID || !env.PAYOS_API_KEY || !env.PAYOS_CHECKSUM_KEY) {
    throw new PayosGatewayError('config', 'Missing PayOS channel credentials');
  }

  return new PayosHttpAdapter({
    clientId: env.PAYOS_CLIENT_ID,
    apiKey: env.PAYOS_API_KEY,
    checksumKey: env.PAYOS_CHECKSUM_KEY,
    baseUrl: env.PAYOS_BASE_URL,
    checkoutBaseUrl: env.PAYOS_CHECKOUT_BASE_URL,
    timeoutMs: env.PAYOS_TIMEOUT_MS,
  });
}
