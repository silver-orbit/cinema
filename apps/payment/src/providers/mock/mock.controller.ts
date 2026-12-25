import type { ProviderEventsService } from '@/services/provider-events.service';
import type { MockAdapter } from './mock.adapter';
import { SuccessResponse } from '@repo/contracts';
import type { Payment } from '@/model/payments.model';
import { transferNoteOf } from '../transfer-note';

export class MockController {
  constructor(
    private readonly mock: MockAdapter,
    private readonly events: ProviderEventsService,
  ) {}
  async get(id: string) {
    return response(await this.mock.find(id));
  }

  async settle(id: string, status: 'succeeded' | 'failed', occurredAt?: string) {
    return response(
      await this.events.settleMock(id, status, occurredAt ? new Date(occurredAt) : undefined),
    );
  }
}

function response(payment: Payment) {
  const { id, amount, status, providerExpiresAt, provider, providerOrderCode } = payment;
  return SuccessResponse.of({
    id,
    amount,
    status,
    expiresAt: providerExpiresAt.toISOString(),
    transferNote: transferNoteOf(provider, providerOrderCode),
  });
}
