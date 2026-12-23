import type { ProviderEventsService } from '@/services/provider-events.service';
import type { Env } from '@/config';
import type { PaymentsRepository } from '@/model/payments.repository';
import type { PaymentGateway, PaymentWebhookVerifier } from '@/services/payments.ports';
import { MockAdapter, MockController, mockEndpoints } from './mock';
import { PayosAdapter } from './payos';
import type { Endpoint } from '@repo/backend/internal-http';

export function createProvider(
  env: Env,
  repository: PaymentsRepository,
  events: ProviderEventsService,
): {
  gateway: PaymentGateway;
  endpoints: Endpoint[];
  webhookVerifier: PaymentWebhookVerifier | null;
} {
  if (env.PAYMENT_PROVIDER === 'mock') {
    if ((env.NODE_ENV as string) === 'production') {
      throw new Error('Mock payment provider cannot be enabled in production');
    }
    const gateway = new MockAdapter(
      repository,
      env.MOCK_CHECKOUT_BASE_URL ?? 'http://localhost:' + env.PORT,
    );
    return {
      gateway,
      endpoints: mockEndpoints(new MockController(gateway, events)),
      webhookVerifier: null,
    };
  }
  const gateway = new PayosAdapter({
    clientId: env.PAYOS_CLIENT_ID,
    apiKey: env.PAYOS_API_KEY,
    checksumKey: env.PAYOS_CHECKSUM_KEY,
    returnUrl: env.PAYOS_RETURN_URL,
    cancelUrl: env.PAYOS_CANCEL_URL,
    baseUrl: env.PAYOS_BASE_URL,
    checkoutBaseUrl: env.PAYOS_CHECKOUT_BASE_URL.replace(/\/+$/, ''),
    timeoutMs: env.PAYOS_TIMEOUT_MS,
  });
  return {
    gateway,
    endpoints: [],
    webhookVerifier: gateway,
  };
}
