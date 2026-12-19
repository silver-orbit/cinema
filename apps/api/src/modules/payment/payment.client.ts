import {
  createPaymentDtoSchema,
  createServiceClient,
  createServiceTokenSigner,
  importServicePrivateKey,
  type CreatePaymentBody,
  type CreatePaymentDto,
  type ServiceClient,
} from '@repo/backend';
import { SERVICE_NAME, type PaymentConfig } from '@/config';

export type CreatePaymentInput = CreatePaymentBody & {
  /** `req.id` of the user request, forwarded as `x-request-id`. */
  requestId?: string;
};

/** Client for the internal `payment` service. */
export class PaymentClient {
  private readonly signToken: ReturnType<typeof createServiceTokenSigner>;
  private readonly call: ServiceClient;

  constructor(config: PaymentConfig) {
    this.signToken = createServiceTokenSigner(
      SERVICE_NAME,
      importServicePrivateKey(config.servicePrivateKey),
    );
    this.call = createServiceClient({ baseUrl: config.baseUrl, timeoutMs: config.timeoutMs });
  }

  async createLink({
    orderId,
    amount,
    expiresAt,
    requestId,
  }: CreatePaymentInput): Promise<CreatePaymentDto> {
    const token = await this.signToken('payment', 'payments:create');
    return this.call(createPaymentDtoSchema, {
      method: 'POST',
      url: '/payments',
      headers: { Authorization: `Bearer ${token}` },
      data: { orderId, amount, expiresAt },
      requestId,
    });
  }
}
