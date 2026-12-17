import {
  PayosGatewayError,
  type CreatePayosLinkInput,
  type PayosGateway,
  type PayosPaymentLink,
} from './payos.types';

export type FakePayosAdapterOptions = {
  checkoutBaseUrl?: string;
};

/**
 * Deterministic in-memory PayOS adapter for local development without live credentials and CI tests.
 */
export class FakePayosAdapter implements PayosGateway {
  private readonly checkoutBaseUrl: string;
  private readonly links = new Map<number, PayosPaymentLink>();

  constructor({ checkoutBaseUrl = 'https://pay.payos.vn/web' }: FakePayosAdapterOptions = {}) {
    this.checkoutBaseUrl = checkoutBaseUrl.replace(/\/+$/, '');
  }

  async createPaymentLink(input: CreatePayosLinkInput): Promise<PayosPaymentLink> {
    if (!Number.isSafeInteger(input.orderCode) || input.orderCode <= 0) {
      throw new PayosGatewayError('rejected', 'Invalid PayOS orderCode');
    }
    if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
      throw new PayosGatewayError('rejected', 'Invalid PayOS amount');
    }

    if (this.links.has(input.orderCode)) {
      throw new PayosGatewayError('duplicate', 'PayOS payment link already exists for orderCode', {
        providerCode: '231',
      });
    }

    const paymentLinkId = `fake_${input.orderCode}`;
    const link: PayosPaymentLink = {
      paymentLinkId,
      orderCode: input.orderCode,
      amount: input.amount,
      state: 'pending',
      rawStatus: 'PENDING',
      checkoutUrl: `${this.checkoutBaseUrl}/${paymentLinkId}`,
      amountPaid: 0,
      amountRemaining: input.amount,
    };

    this.links.set(input.orderCode, link);
    return { ...link };
  }

  async getPaymentLink(orderCode: number): Promise<PayosPaymentLink | null> {
    const link = this.links.get(orderCode);
    return link ? { ...link } : null;
  }
}
