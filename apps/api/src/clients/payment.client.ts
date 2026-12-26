import { SERVICE_NAME, type PaymentConfig } from '@/config';
import type {
  OrderPaymentHistory,
  OrderPaymentLink,
  OrderPaymentRequest,
  OrderPayments,
} from '@/modules/orders';
import type { ReconciliationClient } from '@/modules/reconciliations';
import type { OrderTransferNotes } from '@/modules/refunds';
import {
  cancelPaymentDtoSchema,
  createPaymentDtoSchema,
  createServiceClient,
  createServiceTokenSigner,
  GatewayTimeoutException,
  importServicePrivateKey,
  PAYMENT_ERROR_CODE,
  paymentAttemptSchema,
  ReconciliationAlreadyClosedException,
  reconciliationCaseSchema,
  reconciliationDetailDtoSchema,
  ReconciliationNotFoundException,
  ServiceCallException,
  ServiceUnavailableException,
  type CancelPaymentBody,
  type CloseReconciliationBody,
  type CreatePaymentBody,
  type PaymentAttempt,
  type PaymentCancelOutcome,
  type ReconciliationCase,
  type ReconciliationCasesQuery,
  type ReconciliationDetailDto,
  type ServiceClient,
} from '@repo/backend';
import {
  errorResponseSchema,
  paginatedResponseSchema,
  REQUEST_ID_HEADER,
  type Page,
} from '@repo/contracts';
import axios, { isAxiosError, type AxiosInstance } from 'axios';
import { z } from 'zod';

// PayOS cancel requires two calls (cancel + lookup), each up to 5s.
const CANCEL_PAYMENT_TIMEOUT_MS = 15_000;
const reconciliationPageEnvelopeSchema = paginatedResponseSchema(reconciliationCaseSchema);

/** Client for the internal `payment` service. */
export class PaymentClient
  implements OrderPayments, OrderPaymentHistory, OrderTransferNotes, ReconciliationClient
{
  private readonly signToken: ReturnType<typeof createServiceTokenSigner>;
  private readonly call: ServiceClient;
  private readonly http: AxiosInstance;
  private readonly qrEnabled: boolean;

  constructor(config: PaymentConfig) {
    this.qrEnabled = config.qrEnabled;
    this.signToken = createServiceTokenSigner(
      SERVICE_NAME,
      importServicePrivateKey(config.servicePrivateKey),
    );
    this.call = createServiceClient({ baseUrl: config.baseUrl, timeoutMs: config.timeoutMs });
    this.http = axios.create({ baseURL: config.baseUrl, timeout: config.timeoutMs });
  }

  async createLink({
    orderId,
    amount,
    expiresAt,
    providerExpiresAt,
    requestId,
  }: OrderPaymentRequest): Promise<OrderPaymentLink> {
    const token = await this.signToken('payment', 'payments:create');
    const data: CreatePaymentBody = {
      orderId,
      amount,
      expiresAt: expiresAt.toISOString(),
      providerExpiresAt: providerExpiresAt?.toISOString(),
    };
    try {
      const payment = await this.call(createPaymentDtoSchema, {
        method: 'POST',
        url: '/internal/payments',
        headers: { Authorization: `Bearer ${token}` },
        data,
        requestId,
      });
      if (payment.status === 'expired') return { status: 'expired' };
      if (payment.status !== 'pending') return { status: 'unavailable' };
      return {
        status: 'pending',
        paymentId: payment.paymentId,
        checkoutUrl: payment.checkoutUrl,
        ...(payment.checkoutExpiresAt
          ? { checkoutExpiresAt: new Date(payment.checkoutExpiresAt) }
          : {}),
        qr: this.qrEnabled ? (payment.qr ?? null) : null,
      };
    } catch (error) {
      if (error instanceof ServiceCallException) {
        switch (error.body.code) {
          case PAYMENT_ERROR_CODE.ORDER_EXPIRED:
            return { status: 'expired' };
          case PAYMENT_ERROR_CODE.AMOUNT_MISMATCH:
            return { status: 'amount_mismatch' };
        }
      }
      throw error;
    }
  }

  async cancel(orderId: string, requestId?: string): Promise<PaymentCancelOutcome> {
    try {
      const token = await this.signToken('payment', 'payments:cancel');
      const data: CancelPaymentBody = { orderId };
      const result = await this.call(cancelPaymentDtoSchema, {
        method: 'POST',
        url: '/internal/payments/cancel',
        headers: { Authorization: `Bearer ${token}` },
        data,
        timeout: CANCEL_PAYMENT_TIMEOUT_MS,
        requestId,
      });
      return result.outcome;
    } catch {
      return 'unknown';
    }
  }

  async listAttempts(orderId: string, requestId?: string): Promise<PaymentAttempt[]> {
    const token = await this.signToken('payment', 'payments:read');
    return this.call(z.array(paymentAttemptSchema), {
      method: 'GET',
      url: '/internal/payments',
      params: { orderId, page: 1, limit: 100 },
      headers: { Authorization: `Bearer ${token}` },
      requestId,
    });
  }

  async transferNotes(orderId: string, requestId?: string): Promise<string[]> {
    const attempts = await this.listAttempts(orderId, requestId);
    return attempts.flatMap(({ transferNote }) => transferNote ?? []);
  }

  async listReconciliations(
    query: ReconciliationCasesQuery,
    requestId?: string,
  ): Promise<Page<ReconciliationCase>> {
    const token = await this.signToken('payment', 'payments:read');
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (requestId) headers[REQUEST_ID_HEADER] = requestId;
    try {
      const response = await this.http.request<unknown>({
        method: 'GET',
        url: '/internal/reconciliations',
        params: query,
        headers,
      });
      const parsed = reconciliationPageEnvelopeSchema.parse(response.data);
      return {
        items: parsed.data,
        page: parsed.meta.page,
        limit: parsed.meta.limit,
        total: parsed.meta.total,
      };
    } catch (error) {
      if (isAxiosError(error)) {
        if (error.code === 'ECONNABORTED') throw new GatewayTimeoutException({ cause: error });
        const body = errorResponseSchema.safeParse(error.response?.data);
        if (error.response && body.success) {
          throw new ServiceCallException(error.response.status, body.data, error);
        }
      }
      throw new ServiceUnavailableException({ cause: error });
    }
  }

  async getReconciliation(id: string, requestId?: string): Promise<ReconciliationDetailDto> {
    const token = await this.signToken('payment', 'payments:read');
    try {
      return await this.call(reconciliationDetailDtoSchema, {
        method: 'GET',
        url: `/internal/reconciliations/${encodeURIComponent(id)}`,
        headers: { Authorization: `Bearer ${token}` },
        requestId,
      });
    } catch (error) {
      this.rethrowReconciliationError(error);
      throw error;
    }
  }

  async closeReconciliation(
    id: string,
    body: CloseReconciliationBody,
    requestId?: string,
  ): Promise<ReconciliationDetailDto> {
    const token = await this.signToken('payment', 'reconciliations:close');
    try {
      return await this.call(reconciliationDetailDtoSchema, {
        method: 'POST',
        url: `/internal/reconciliations/${encodeURIComponent(id)}/close`,
        headers: { Authorization: `Bearer ${token}` },
        data: body,
        requestId,
      });
    } catch (error) {
      this.rethrowReconciliationError(error);
      throw error;
    }
  }

  private rethrowReconciliationError(error: unknown): void {
    if (!(error instanceof ServiceCallException)) return;
    switch (error.body.code) {
      case PAYMENT_ERROR_CODE.RECONCILIATION_NOT_FOUND:
        throw new ReconciliationNotFoundException({ message: error.body.message, cause: error });
      case PAYMENT_ERROR_CODE.RECONCILIATION_ALREADY_CLOSED:
        throw new ReconciliationAlreadyClosedException({
          message: error.body.message,
          cause: error,
        });
    }
  }
}
