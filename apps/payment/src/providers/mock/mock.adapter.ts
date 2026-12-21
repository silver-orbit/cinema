import { ConflictException, ResourceNotFoundException } from '@repo/backend';
import type { PaymentsRepository } from '@/model/payments.repository';
import {
  GatewayError,
  type PaymentGateway,
  type PrepareAttempt,
  type CreateLink,
  type GatewayLink,
} from '@/services/payments.ports';

export class MockAdapter implements PaymentGateway {
  readonly provider = 'mock';
  constructor(
    private readonly repository: PaymentsRepository,
    private readonly baseUrl: string,
  ) {}

  prepareAttempt({ orderId, attempt }: PrepareAttempt) {
    return { reference: 'mock-' + orderId + '-' + attempt };
  }

  async createLink(input: CreateLink): Promise<GatewayLink> {
    if (input.expiresAt <= input.now) throw new GatewayError('expired', 'Expired mock payment');
    return this.link(input.paymentId, input.reference, input.amount, 'pending');
  }

  async findLink(reference: string): Promise<GatewayLink | null> {
    const row = await this.repository.findByReference(this.provider, reference);
    if (!row) return null;
    const state =
      row.status === 'succeeded'
        ? 'paid'
        : row.status === 'pending' && row.expiresAt <= new Date()
          ? 'expired'
          : row.status;
    return this.link(row.id, reference, row.amount, state);
  }

  async settle(id: string, status: 'succeeded' | 'failed') {
    const updated = await this.repository.settlePending(id, this.provider, status);
    const row = updated ?? (await this.find(id));
    if (row.status !== status)
      throw new ConflictException({ message: 'Mock payment has expired or already settled' });
    return row;
  }

  async find(id: string) {
    const row = await this.repository.findById(id);
    if (!row || row.provider !== this.provider) throw new ResourceNotFoundException();
    return row;
  }

  private link(
    id: string,
    reference: string,
    amount: number,
    state: GatewayLink['state'],
  ): GatewayLink {
    const checkoutUrl = new URL('/api/v1/mock/payments/' + id, this.baseUrl).href;
    return {
      reference,
      providerRef: id,
      amount,
      state,
      checkoutUrl,
      qr: {
        format: 'url',
        data: checkoutUrl,
        bankBin: null,
        accountNumber: null,
        accountName: null,
        transferNote: null,
      },
    };
  }
}
