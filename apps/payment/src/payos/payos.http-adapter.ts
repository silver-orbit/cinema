import { MAX_PAYMENT_AMOUNT_VND } from '@repo/backend';
import axios, { isAxiosError, type AxiosInstance } from 'axios';
import { z } from 'zod';
import { PAYOS_MAX_TIMEOUT_MS, PAYOS_MIN_TIMEOUT_MS } from '@/config';
import { signPayosPaymentRequest, verifyPayosResponseSignature } from './payos.signature';
import {
  interpretPayosLinkState,
  PayosGatewayError,
  type CreatePayosLinkInput,
  type PayosGateway,
  type PayosPaymentLink,
} from './payos.types';

const INT32_MAX = 2_147_483_647;
const PAYOS_SUCCESS_CODE = '00';
const PAYOS_NOT_FOUND_CODE = '101';
const PAYOS_DUPLICATE_ORDER_CODE = '231';
const PAYOS_AUTH_CONFIG_CODES = new Set(['20', '401', '403']);

const configSchema = z.object({
  clientId: z.string().trim().min(1),
  apiKey: z.string().trim().min(1),
  checksumKey: z.string().trim().min(1),
  baseUrl: z.url({ protocol: /^https?$/ }).default('https://api-merchant.payos.vn'),
  checkoutBaseUrl: z.url({ protocol: /^https?$/ }).default('https://pay.payos.vn/web'),
  timeoutMs: z.number().int().min(PAYOS_MIN_TIMEOUT_MS).max(PAYOS_MAX_TIMEOUT_MS).default(5000),
});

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

const createLinkDataSchema = z.object({
  paymentLinkId: z.string().min(1),
  orderCode: z.number().int().positive(),
  amount: z.number().int().positive(),
  amountPaid: z.number().int().nonnegative().nullish(),
  amountRemaining: z.number().int().nonnegative().nullish(),
  status: z.string().min(1),
  checkoutUrl: z.url({ protocol: /^https?$/ }),
});

const getLinkDataSchema = z.object({
  id: z.string().min(1),
  orderCode: z.number().int().positive(),
  amount: z.number().int().positive(),
  amountPaid: z.number().int().nonnegative().nullish(),
  amountRemaining: z.number().int().nonnegative().nullish(),
  status: z.string().min(1),
  checkoutUrl: z.url({ protocol: /^https?$/ }).nullish(),
});

export type PayosHttpConfig = z.input<typeof configSchema> & {
  httpClient?: AxiosInstance;
};

export class PayosHttpAdapter implements PayosGateway {
  private readonly clientId: string;
  private readonly apiKey: string;
  private readonly checksumKey: string;
  private readonly checkoutBaseUrl: string;
  private readonly timeoutMs: number;
  private readonly http: AxiosInstance;

  constructor(rawConfig: PayosHttpConfig) {
    const parsed = configSchema.safeParse(rawConfig);
    if (!parsed.success) {
      throw new PayosGatewayError('config', 'Invalid PayOS adapter configuration');
    }

    const config = parsed.data;
    this.clientId = config.clientId;
    this.apiKey = config.apiKey;
    this.checksumKey = config.checksumKey;
    this.checkoutBaseUrl = config.checkoutBaseUrl.replace(/\/+$/, '');
    this.timeoutMs = config.timeoutMs;
    this.http =
      rawConfig.httpClient ??
      axios.create({
        baseURL: config.baseUrl.replace(/\/+$/, ''),
        timeout: config.timeoutMs,
      });
  }

  async createPaymentLink(rawInput: CreatePayosLinkInput): Promise<PayosPaymentLink> {
    const parsedInput = createInputSchema.safeParse(rawInput);
    if (!parsedInput.success) {
      throw new PayosGatewayError('rejected', 'Invalid PayOS payment link parameters');
    }

    const input = parsedInput.data;
    const signature = signPayosPaymentRequest(
      {
        amount: input.amount,
        cancelUrl: input.cancelUrl,
        description: input.description,
        orderCode: input.orderCode,
        returnUrl: input.returnUrl,
      },
      this.checksumKey,
    );

    let responseData: unknown;
    try {
      const response = await this.http.request<unknown>({
        method: 'POST',
        url: '/v2/payment-requests',
        timeout: this.timeoutMs,
        headers: this.buildAuthHeaders(),
        data: {
          orderCode: input.orderCode,
          amount: input.amount,
          description: input.description,
          cancelUrl: input.cancelUrl,
          returnUrl: input.returnUrl,
          expiredAt: input.expiredAt,
          signature,
        },
      });
      responseData = response.data;
    } catch (error) {
      throw this.toSanitizedHttpError(error);
    }

    const envelope = payosEnvelopeSchema.safeParse(responseData);
    if (!envelope.success) {
      throw new PayosGatewayError('unavailable', 'Unexpected response shape from PayOS');
    }

    if (envelope.data.code !== PAYOS_SUCCESS_CODE) {
      throw this.toBusinessError(envelope.data.code);
    }

    if (
      !verifyPayosResponseSignature(envelope.data.data, envelope.data.signature, this.checksumKey)
    ) {
      throw new PayosGatewayError('unavailable', 'Invalid or missing PayOS response signature');
    }

    const linkData = createLinkDataSchema.safeParse(envelope.data.data);
    if (!linkData.success) {
      throw new PayosGatewayError('unavailable', 'Incomplete payment link data from PayOS');
    }

    const amountPaid = linkData.data.amountPaid ?? undefined;
    const amountRemaining = linkData.data.amountRemaining ?? undefined;
    const rawStatus = sanitizeRawStatus(linkData.data.status);

    return {
      paymentLinkId: linkData.data.paymentLinkId,
      orderCode: linkData.data.orderCode,
      amount: linkData.data.amount,
      state: interpretPayosLinkState(rawStatus, amountPaid),
      rawStatus,
      checkoutUrl: linkData.data.checkoutUrl,
      ...(amountPaid !== undefined ? { amountPaid } : {}),
      ...(amountRemaining !== undefined ? { amountRemaining } : {}),
    };
  }

  async getPaymentLink(orderCode: number): Promise<PayosPaymentLink | null> {
    if (!Number.isSafeInteger(orderCode) || orderCode <= 0) {
      throw new PayosGatewayError('rejected', 'Invalid PayOS orderCode');
    }

    let responseData: unknown;
    try {
      const response = await this.http.request<unknown>({
        method: 'GET',
        url: `/v2/payment-requests/${orderCode}`,
        timeout: this.timeoutMs,
        headers: this.buildAuthHeaders(),
      });
      responseData = response.data;
    } catch (error) {
      throw this.toSanitizedHttpError(error);
    }

    const envelope = payosEnvelopeSchema.safeParse(responseData);
    if (!envelope.success) {
      throw new PayosGatewayError('unavailable', 'Unexpected response shape from PayOS');
    }

    if (envelope.data.code === PAYOS_NOT_FOUND_CODE) {
      return null;
    }

    if (envelope.data.code !== PAYOS_SUCCESS_CODE) {
      throw this.toBusinessError(envelope.data.code);
    }

    if (
      !verifyPayosResponseSignature(envelope.data.data, envelope.data.signature, this.checksumKey)
    ) {
      throw new PayosGatewayError('unavailable', 'Invalid or missing PayOS response signature');
    }

    const linkData = getLinkDataSchema.safeParse(envelope.data.data);
    if (!linkData.success) {
      throw new PayosGatewayError('unavailable', 'Incomplete payment link info from PayOS');
    }

    const amountPaid = linkData.data.amountPaid ?? undefined;
    const amountRemaining = linkData.data.amountRemaining ?? undefined;
    const rawStatus = sanitizeRawStatus(linkData.data.status);

    return {
      paymentLinkId: linkData.data.id,
      orderCode: linkData.data.orderCode,
      amount: linkData.data.amount,
      state: interpretPayosLinkState(rawStatus, amountPaid),
      rawStatus,
      checkoutUrl:
        linkData.data.checkoutUrl ??
        `${this.checkoutBaseUrl}/${encodeURIComponent(linkData.data.id)}`,
      ...(amountPaid !== undefined ? { amountPaid } : {}),
      ...(amountRemaining !== undefined ? { amountRemaining } : {}),
    };
  }

  private buildAuthHeaders(): Record<string, string> {
    return {
      'x-client-id': this.clientId,
      'x-api-key': this.apiKey,
    };
  }

  private toBusinessError(providerCode: string, httpStatus?: number): PayosGatewayError {
    if (providerCode === PAYOS_DUPLICATE_ORDER_CODE) {
      return new PayosGatewayError('duplicate', 'PayOS payment link already exists for orderCode', {
        providerCode,
        httpStatus,
      });
    }

    if (PAYOS_AUTH_CONFIG_CODES.has(providerCode)) {
      return new PayosGatewayError(
        'config',
        'PayOS rejected channel credentials or configuration',
        { providerCode, httpStatus },
      );
    }

    return new PayosGatewayError('rejected', 'PayOS rejected payment link request', {
      providerCode,
      httpStatus,
    });
  }

  private toSanitizedHttpError(error: unknown): PayosGatewayError {
    if (error instanceof PayosGatewayError) return error;

    if (isAxiosError(error)) {
      if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
        return new PayosGatewayError('timeout', 'PayOS request timed out');
      }

      const httpStatus = error.response?.status;
      if (httpStatus === 401 || httpStatus === 403) {
        return new PayosGatewayError(
          'config',
          'PayOS rejected channel credentials or configuration',
          { httpStatus },
        );
      }

      const envelope = payosEnvelopeSchema.safeParse(error.response?.data);
      if (envelope.success && envelope.data.code !== PAYOS_SUCCESS_CODE) {
        return this.toBusinessError(envelope.data.code, httpStatus);
      }

      return new PayosGatewayError('unavailable', 'PayOS gateway request failed', {
        httpStatus,
      });
    }

    return new PayosGatewayError('unavailable', 'PayOS gateway request failed');
  }
}

function sanitizeRawStatus(rawStatus: string): string {
  return rawStatus.trim().slice(0, 32);
}
