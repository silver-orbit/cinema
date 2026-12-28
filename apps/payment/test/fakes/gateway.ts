import {
  GatewayError,
  type CreateLink,
  type PaymentGateway,
  type GatewayLink,
} from '@/services/payments.ports';

export function referenceFor(id: string, attempt: number) {
  return 'ref-' + id + '-' + attempt;
}
export const preparation = {
  provider: 'mock',
  prepareAttempt: ({ orderId, attempt }) => ({ reference: referenceFor(orderId, attempt) }),
  cancelLink: async () => null,
} satisfies Pick<PaymentGateway, 'provider' | 'prepareAttempt' | 'cancelLink'>;
export class FakeGateway implements PaymentGateway {
  readonly provider = 'mock';
  prepareAttempt = preparation.prepareAttempt;
  private readonly links = new Map<string, GatewayLink>();
  async createLink({ reference, amount }: CreateLink): Promise<GatewayLink> {
    if (this.links.has(reference)) throw new GatewayError('duplicate', 'Duplicate');
    const link: GatewayLink = {
      reference,
      amount,
      providerRef: 'fake_' + reference,
      checkoutUrl: 'https://example.org/fake_' + reference,
      state: 'pending',
    };
    this.links.set(reference, link);
    return link;
  }

  async findLink(reference: string) {
    return this.links.get(reference) ?? null;
  }

  async cancelLink(reference: string) {
    const existing = this.links.get(reference);
    if (!existing) return null;
    if (existing.state === 'paid') {
      return { ...existing, amountPaid: existing.amount, amountRemaining: 0 };
    }
    const cancelled: GatewayLink = {
      ...existing,
      state: 'expired',
      amountPaid: 0,
      amountRemaining: existing.amount,
    };
    this.links.set(reference, cancelled);
    return cancelled;
  }
}
