import { MAX_PAYMENT_AMOUNT_VND } from '@repo/backend';
import axios, { isAxiosError, type AxiosInstance } from 'axios';
import { z } from 'zod';

import { signPayosPaymentRequest, verifyPayosResponseSignature } from './payos.signature';
import {
  GatewayError,
  type CreateLink,
  type PaymentGateway,
  type PaymentWebhookVerifier,
  type PrepareAttempt,
  type VerifiedWebhook,
} from '@/services/payments.ports';
import {
  derivePayosOrderCode,
  formatPayosDescription,
  mapLink,
  verifyAndMapPayosWebhook,
} from './payos.mapper';

const INT32_MAX = 2_147_483_647;
const PAYOS_SUCCESS_CODE = '00';
const PAYOS_NOT_FOUND_CODE = '101';
const PAYOS_DUPLICATE_ORDER_CODE = '231';
const PAYOS_AUTH_CONFIG_CODES = new Set(['20', '401', '403']);

type PayosConfig = {
  clientId: string;
  apiKey: string;
  checksumKey: string;
  baseUrl: string;
  checkoutBaseUrl: string;
  timeoutMs: number;
  returnUrl: string;
  cancelUrl: string;
};
const createInputSchema = z.object({
  orderCode: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  amount: z.number().int().positive().max(MAX_PAYMENT_AMOUNT_VND),
  description: z.string().trim().min(1).max(25),
  returnUrl: z.url({ protocol: /^https?$/ }),
  cancelUrl: z.url({ protocol: /^https?$/ }),
  expiredAt: z.number().int().positive().max(INT32_MAX),
});

const payosEnvelopeSchema = z.object({
  code: z.string(),
  desc: z.string().optional(),
  data: z.unknown().nullable().optional(),
  signature: z.string().optional(),
});

export class PayosAdapter implements PaymentGateway, PaymentWebhookVerifier {
  readonly provider = 'payos';
  private readonly http: AxiosInstance;
  constructor(private readonly config: PayosConfig) {
    this.http = axios.create({
      baseURL: config.baseUrl,
      timeout: config.timeoutMs,
      headers: { 'x-client-id': config.clientId, 'x-api-key': config.apiKey },
    });
  }

  verifyWebhook(body: unknown): VerifiedWebhook {
    return verifyAndMapPayosWebhook(body, this.config.checksumKey);
  }

  checkoutDeadline(expiresAt: Date) {
    return new Date(Math.floor(expiresAt.getTime() / 1000) * 1000);
  }

  prepareAttempt({ orderId, attempt, expiresAt, now }: PrepareAttempt) {
    unixDeadline(expiresAt, now);
    return { reference: String(derivePayosOrderCode(orderId, attempt)) };
  }

  async createLink(input: CreateLink) {
    const orderCode = parseCode(input.reference);
    const body = createInputSchema.parse({
      orderCode,
      amount: input.amount,
      description: formatPayosDescription(orderCode),
      returnUrl: this.config.returnUrl,
      cancelUrl: this.config.cancelUrl,
      expiredAt: unixDeadline(input.expiresAt, input.now),
    });
    const { amount, description, returnUrl, cancelUrl } = body;
    const signature = signPayosPaymentRequest(
      { amount, orderCode, description, returnUrl, cancelUrl },
      this.config.checksumKey,
    );
    const raw = await this.request('POST', '/v2/payment-requests', { ...body, signature });
    return mapLink(raw, 'POST', this.config.checkoutBaseUrl);
  }

  async findLink(reference: string) {
    const raw = await this.request('GET', '/v2/payment-requests/' + parseCode(reference));
    return raw === null ? null : mapLink(raw, 'GET', this.config.checkoutBaseUrl);
  }

  async cancelLink(reference: string, reason?: string) {
    const orderCode = parseCode(reference);
    const body = reason ? { cancellationReason: reason } : undefined;
    try {
      await this.request('POST', '/v2/payment-requests/' + orderCode + '/cancel', body);
    } catch (error) {
      // PayOS rejects cancel when a link is already paid, cancelled, or absent; always re-fetch.
      if (!(error instanceof GatewayError) || error.kind !== 'rejected') throw error;
    }
    return this.findLink(reference);
  }

  private async request(method: 'POST' | 'GET', url: string, data?: unknown) {
    let response;
    try {
      response = await this.http.request<unknown>({ method, url, data });
    } catch (error) {
      throw this.toSanitizedHttpError(error);
    }
    const envelope = payosEnvelopeSchema.safeParse(response.data);
    if (!envelope.success)
      throw new GatewayError('unavailable', 'Unexpected response shape from PayOS');
    const result = envelope.data;
    if (method === 'GET' && response.status === 200 && result.code === PAYOS_NOT_FOUND_CODE)
      return null;
    if (result.code !== PAYOS_SUCCESS_CODE) throw this.toBusinessError(result.code);
    if (!verifyPayosResponseSignature(result.data, result.signature, this.config.checksumKey))
      throw new GatewayError('unavailable', 'Invalid or missing PayOS response signature');
    return result.data;
  }

  private toBusinessError(providerCode: string, httpStatus?: number): GatewayError {
    if (providerCode === PAYOS_DUPLICATE_ORDER_CODE) {
      return new GatewayError('duplicate', 'PayOS payment link already exists for orderCode', {
        providerCode,
        httpStatus,
      });
    }

    if (PAYOS_AUTH_CONFIG_CODES.has(providerCode)) {
      return new GatewayError('config', 'PayOS rejected channel credentials or configuration', {
        providerCode,
        httpStatus,
      });
    }

    return new GatewayError('rejected', 'PayOS rejected payment link request', {
      providerCode: /^\d{1,4}$/.test(providerCode) ? providerCode : undefined,
      httpStatus,
    });
  }

  private toSanitizedHttpError(error: unknown): GatewayError {
    if (error instanceof GatewayError) return error;

    if (isAxiosError(error)) {
      if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
        return new GatewayError('timeout', 'PayOS request timed out');
      }

      const httpStatus = error.response?.status;
      if (httpStatus === 401 || httpStatus === 403) {
        return new GatewayError('config', 'PayOS rejected channel credentials or configuration', {
          httpStatus,
        });
      }

      const envelope = payosEnvelopeSchema.safeParse(error.response?.data);
      if (envelope.success && envelope.data.code !== PAYOS_SUCCESS_CODE) {
        return this.toBusinessError(envelope.data.code, httpStatus);
      }

      return new GatewayError('unavailable', 'PayOS gateway request failed', {
        httpStatus,
      });
    }

    return new GatewayError('unavailable', 'PayOS gateway request failed');
  }
}

function unixDeadline(date: Date, now: Date) {
  const seconds = Math.floor(date.getTime() / 1000);
  if (
    !Number.isFinite(seconds) ||
    seconds <= Math.floor(now.getTime() / 1000) ||
    seconds > INT32_MAX
  )
    throw new GatewayError('expired', 'Invalid payment deadline');
  return seconds;
}

function parseCode(reference: string) {
  const code = Number(reference);
  if (!Number.isSafeInteger(code) || code <= 0 || String(code) !== reference)
    throw new GatewayError('rejected', 'Invalid PayOS orderCode');
  return code;
}
