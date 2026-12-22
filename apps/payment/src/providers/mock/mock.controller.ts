import type { ProviderEventsService } from '@/services/provider-events.service';
import type { MockAdapter } from './mock.adapter';
import { SuccessResponse } from '@repo/contracts';
import type { Payment } from '@/model/payments.model';

export class MockController {
  constructor(
    private readonly mock: MockAdapter,
    private readonly events: ProviderEventsService,
  ) {}
  async get(id: string) {
    return response(await this.mock.find(id));
  }

  async settle(id: string, status: 'succeeded' | 'failed') {
    return response(await this.events.settleMock(id, status));
  }
}

function response({ id, amount, status, providerExpiresAt }: Payment) {
  return SuccessResponse.of({ id, amount, status, expiresAt: providerExpiresAt.toISOString() });
}
