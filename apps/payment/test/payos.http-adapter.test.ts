import { createHmac } from 'node:crypto';
import { AxiosError, AxiosHeaders, type AxiosInstance, type AxiosRequestConfig } from 'axios';
import { describe, expect, it, vi } from 'vitest';
import {
  derivePayosOrderCode,
  formatPayosDescription,
  interpretPayosLinkState,
  PayosGatewayError,
  PayosHttpAdapter,
  signPayosPaymentRequest,
  signPayosResponseData,
  verifyPayosResponseSignature,
} from '@/payos';

const TEST_CONFIG = {
  clientId: 'test-client-id-secret',
  apiKey: 'test-api-key-secret',
  checksumKey: 'test-checksum-key-secret',
  baseUrl: 'https://api-merchant.payos.vn',
  checkoutBaseUrl: 'https://pay.payos.vn/web',
  timeoutMs: 3000,
};

function createMockHttpClient(
  handler: (config: AxiosRequestConfig) => Promise<{ data: unknown }>,
): AxiosInstance {
  return {
    request: vi.fn(handler),
  } as unknown as AxiosInstance;
}

function signedSuccessEnvelope<T extends Record<string, unknown>>(data: T) {
  return {
    code: '00',
    desc: 'success',
    data,
    signature: signPayosResponseData(data, TEST_CONFIG.checksumKey),
  };
}

describe('PayOS signature, deterministic codes & state interpretation', () => {
  it('derives stable 13-digit safe integer order codes per (orderId, attempt)', () => {
    const orderId = '0194f0c2-7e3a-7b8a-9c1d-1234567890ab';
    const first = derivePayosOrderCode(orderId, 0);
    const repeat = derivePayosOrderCode(orderId, 0);
    const nextAttempt = derivePayosOrderCode(orderId, 1);

    expect(first).toBe(repeat);
    expect(first).not.toBe(nextAttempt);
    expect(Number.isSafeInteger(first)).toBe(true);
    expect(first).toBeGreaterThanOrEqual(1_000_000_000_000);
    expect(first).toBeLessThan(10_000_000_000_000);
  });

  it('formats compact 9-char ASCII description compatible with VietQR banks', () => {
    expect(formatPayosDescription(1234567890123)).toBe('DH7890123');
    expect(formatPayosDescription(42)).toBe('DH0000042');
  });

  it('computes HMAC-SHA256 over alphabetically sorted PayOS fields', () => {
    const payload = {
      amount: 150_000,
      cancelUrl: 'https://cinema.local/cancel',
      description: 'DH7890123',
      orderCode: 1234567890123,
      returnUrl: 'https://cinema.local/return',
    };
    const expected = createHmac('sha256', TEST_CONFIG.checksumKey)
      .update(
        'amount=150000&cancelUrl=https://cinema.local/cancel&description=DH7890123&orderCode=1234567890123&returnUrl=https://cinema.local/return',
      )
      .digest('hex');

    expect(signPayosPaymentRequest(payload, TEST_CONFIG.checksumKey)).toBe(expected);
  });

  it('verifies PayOS response signatures with null fields and nested object arrays', () => {
    const rawData = {
      id: 'link_abc_123',
      orderCode: 1234567890123,
      amount: 150_000,
      amountPaid: 150_000,
      amountRemaining: 0,
      status: 'PAID',
      canceledAt: null,
      cancellationReason: null,
      transactions: [
        {
          reference: 'FT263510001',
          amount: 150_000,
          accountNumber: '113366668888',
          description: 'DH7890123',
        },
      ],
    };

    const signature = signPayosResponseData(rawData, TEST_CONFIG.checksumKey);
    expect(verifyPayosResponseSignature(rawData, signature, TEST_CONFIG.checksumKey)).toBe(true);
    expect(verifyPayosResponseSignature(rawData, undefined, TEST_CONFIG.checksumKey)).toBe(false);
    expect(verifyPayosResponseSignature(rawData, 'not-hex', TEST_CONFIG.checksumKey)).toBe(false);
    expect(
      verifyPayosResponseSignature(
        { ...rawData, transactions: [{ ...rawData.transactions[0], amount: 100 }] },
        signature,
        TEST_CONFIG.checksumKey,
      ),
    ).toBe(false);
  });

  it('distinguishes confirmed PENDING, in-progress, terminal unpaid, and unknown states', () => {
    expect(interpretPayosLinkState('PENDING')).toBe('pending');
    expect(interpretPayosLinkState('PENDING', 0)).toBe('pending');
    expect(interpretPayosLinkState('PENDING', 50_000)).toBe('in_progress');
    expect(interpretPayosLinkState('PROCESSING', 0)).toBe('in_progress');
    expect(interpretPayosLinkState('UNDERPAID', 50_000)).toBe('in_progress');
    expect(interpretPayosLinkState('PAID', 150_000)).toBe('paid');
    expect(interpretPayosLinkState('EXPIRED', 0)).toBe('expired');
    expect(interpretPayosLinkState('CANCELLED', 0)).toBe('failed');
    expect(interpretPayosLinkState('FAILED', 0)).toBe('failed');
    expect(interpretPayosLinkState('EXPIRED', undefined)).toBe('unknown');
    expect(interpretPayosLinkState('CANCELLED', undefined)).toBe('unknown');
    expect(interpretPayosLinkState('EXPIRED', 20_000)).toBe('in_progress');
    expect(interpretPayosLinkState('WAITING_BANK', 0)).toBe('unknown');
  });
});

describe('PayosHttpAdapter', () => {
  it('throws sanitized config error when credentials are missing or invalid', () => {
    expect(
      () =>
        new PayosHttpAdapter({
          ...TEST_CONFIG,
          clientId: '   ',
        }),
    ).toThrowError(PayosGatewayError);

    try {
      new PayosHttpAdapter({ ...TEST_CONFIG, apiKey: '' });
    } catch (error) {
      expect(error).toBeInstanceOf(PayosGatewayError);
      expect((error as PayosGatewayError).kind).toBe('config');
    }
  });

  it('sends signed request, verifies response signature, and maps normalized state', async () => {
    const requests: AxiosRequestConfig[] = [];
    const httpClient = createMockHttpClient(async (config) => {
      requests.push(config);
      return {
        data: signedSuccessEnvelope({
          bin: '970422',
          accountNumber: '113366668888',
          paymentLinkId: '124c33293c934a85be5b7f8761a27a07',
          orderCode: 1234567890123,
          amount: 150_000,
          description: 'DH7890123',
          currency: 'VND',
          status: 'PENDING',
          checkoutUrl: 'https://pay.payos.vn/web/124c33293c934a85be5b7f8761a27a07',
        }),
      };
    });

    const adapter = new PayosHttpAdapter({ ...TEST_CONFIG, httpClient });
    const link = await adapter.createPaymentLink({
      orderCode: 1234567890123,
      amount: 150_000,
      description: 'DH7890123',
      returnUrl: 'https://cinema.local/return',
      cancelUrl: 'https://cinema.local/cancel',
      expiredAt: 1_900_000_000,
    });

    expect(link).toEqual({
      paymentLinkId: '124c33293c934a85be5b7f8761a27a07',
      orderCode: 1234567890123,
      amount: 150_000,
      state: 'pending',
      rawStatus: 'PENDING',
      checkoutUrl: 'https://pay.payos.vn/web/124c33293c934a85be5b7f8761a27a07',
    });
    expect(link.amountPaid).toBeUndefined();
    expect(link.amountRemaining).toBeUndefined();

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      method: 'POST',
      url: '/v2/payment-requests',
      timeout: 3000,
      headers: {
        'x-client-id': TEST_CONFIG.clientId,
        'x-api-key': TEST_CONFIG.apiKey,
      },
    });
    expect((requests[0]?.data as { signature: string }).signature).toMatch(/^[a-f0-9]{64}$/);
  });

  it('rejects POST createPaymentLink responses with missing, invalid, or tampered signature', async () => {
    const baseData = {
      bin: '970422',
      paymentLinkId: '124c33293c934a85be5b7f8761a27a07',
      orderCode: 1234567890123,
      amount: 150_000,
      status: 'PENDING',
      checkoutUrl: 'https://pay.payos.vn/web/124c33293c934a85be5b7f8761a27a07',
    };
    const validSig = signPayosResponseData(baseData, TEST_CONFIG.checksumKey);

    const input = {
      orderCode: 1234567890123,
      amount: 150_000,
      description: 'DH7890123',
      returnUrl: 'https://cinema.local/return',
      cancelUrl: 'https://cinema.local/cancel',
      expiredAt: 1_900_000_000,
    };

    for (const badResponse of [
      { code: '00', desc: 'success', data: baseData },
      { code: '00', desc: 'success', data: baseData, signature: '0'.repeat(64) },
      {
        code: '00',
        desc: 'success',
        data: { ...baseData, bin: '970415' },
        signature: validSig,
      },
    ]) {
      const adapter = new PayosHttpAdapter({
        ...TEST_CONFIG,
        httpClient: createMockHttpClient(async () => ({ data: badResponse })),
      });
      await expect(adapter.createPaymentLink(input)).rejects.toMatchObject({
        kind: 'unavailable',
      });
    }
  });

  it('reconciles signed GET responses and distinguishes HTTP 200 code 101 from HTTP 404', async () => {
    const adapter = new PayosHttpAdapter({
      ...TEST_CONFIG,
      httpClient: createMockHttpClient(async () => ({
        data: signedSuccessEnvelope({
          id: 'link_abc_123',
          orderCode: 1234567890123,
          amount: 150_000,
          amountPaid: 150_000,
          amountRemaining: 0,
          status: 'PAID',
          canceledAt: null,
          cancellationReason: null,
          transactions: [
            {
              reference: 'FT263510001',
              amount: 150_000,
              accountNumber: '113366668888',
            },
          ],
        }),
      })),
    });

    await expect(adapter.getPaymentLink(1234567890123)).resolves.toEqual({
      paymentLinkId: 'link_abc_123',
      orderCode: 1234567890123,
      amount: 150_000,
      amountPaid: 150_000,
      amountRemaining: 0,
      state: 'paid',
      rawStatus: 'PAID',
      checkoutUrl: 'https://pay.payos.vn/web/link_abc_123',
    });

    const unknownStatusAdapter = new PayosHttpAdapter({
      ...TEST_CONFIG,
      httpClient: createMockHttpClient(async () => ({
        data: signedSuccessEnvelope({
          id: 'link_unknown_1',
          orderCode: 1234567890123,
          amount: 150_000,
          amountPaid: null,
          amountRemaining: null,
          status: 'BANK_VERIFYING',
        }),
      })),
    });

    const unknownLink = await unknownStatusAdapter.getPaymentLink(1234567890123);
    expect(unknownLink).toEqual({
      paymentLinkId: 'link_unknown_1',
      orderCode: 1234567890123,
      amount: 150_000,
      state: 'unknown',
      rawStatus: 'BANK_VERIFYING',
      checkoutUrl: 'https://pay.payos.vn/web/link_unknown_1',
    });
    expect(unknownLink?.amountPaid).toBeUndefined();
    expect(unknownLink?.amountRemaining).toBeUndefined();

    // HTTP 200 with PayOS business code 101 means orderCode does not exist on PayOS -> null.
    const notFoundCodeAdapter = new PayosHttpAdapter({
      ...TEST_CONFIG,
      httpClient: createMockHttpClient(async () => ({
        data: { code: '101', desc: 'Mã thanh toán không tồn tại' },
      })),
    });
    await expect(notFoundCodeAdapter.getPaymentLink(1234567890123)).resolves.toBeNull();

    // Generic HTTP 404 (e.g. wrong base URL / gateway error) must NOT return null.
    const http404Adapter = new PayosHttpAdapter({
      ...TEST_CONFIG,
      httpClient: createMockHttpClient(async () => {
        throw new AxiosError('Not Found', 'ERR_BAD_REQUEST', undefined, undefined, {
          status: 404,
          statusText: 'Not Found',
          headers: new AxiosHeaders(),
          config: { headers: new AxiosHeaders() },
          data: { message: 'Route not found' },
        });
      }),
    });

    await expect(http404Adapter.getPaymentLink(1234567890123)).rejects.toMatchObject({
      kind: 'unavailable',
      httpStatus: 404,
    });
  });

  it('rejects GET getPaymentLink responses with missing, invalid, or tampered signature', async () => {
    const baseData = {
      id: 'link_abc_123',
      orderCode: 1234567890123,
      amount: 150_000,
      amountPaid: 150_000,
      amountRemaining: 0,
      status: 'PAID',
      transactions: [{ reference: 'FT263510001', amount: 150_000 }],
    };
    const validSig = signPayosResponseData(baseData, TEST_CONFIG.checksumKey);

    for (const badResponse of [
      { code: '00', desc: 'success', data: baseData },
      { code: '00', desc: 'success', data: baseData, signature: 'f'.repeat(64) },
      {
        code: '00',
        desc: 'success',
        data: {
          ...baseData,
          transactions: [{ reference: 'FT263510001', amount: 1 }],
        },
        signature: validSig,
      },
    ]) {
      const adapter = new PayosHttpAdapter({
        ...TEST_CONFIG,
        httpClient: createMockHttpClient(async () => ({ data: badResponse })),
      });
      await expect(adapter.getPaymentLink(1234567890123)).rejects.toMatchObject({
        kind: 'unavailable',
      });
    }
  });

  it('maps timeout, duplicate, and config errors without leaking credentials or signed payload', async () => {
    const timeoutAxiosError = new AxiosError('timeout of 3000ms exceeded', 'ECONNABORTED', {
      headers: new AxiosHeaders({
        'x-client-id': TEST_CONFIG.clientId,
        'x-api-key': TEST_CONFIG.apiKey,
      }),
      data: { checksum: TEST_CONFIG.checksumKey },
    });

    const timeoutAdapter = new PayosHttpAdapter({
      ...TEST_CONFIG,
      httpClient: createMockHttpClient(async () => {
        throw timeoutAxiosError;
      }),
    });

    let caught: unknown;
    try {
      await timeoutAdapter.createPaymentLink({
        orderCode: 1234567890123,
        amount: 150_000,
        description: 'DH7890123',
        returnUrl: 'https://cinema.local/return',
        cancelUrl: 'https://cinema.local/cancel',
        expiredAt: 1_900_000_000,
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(PayosGatewayError);
    expect((caught as PayosGatewayError).kind).toBe('timeout');
    expect((caught as PayosGatewayError).cause).toBeUndefined();
    const serialized =
      JSON.stringify(caught) + (caught as Error).message + ((caught as Error).stack ?? '');
    expect(serialized).not.toContain(TEST_CONFIG.clientId);
    expect(serialized).not.toContain(TEST_CONFIG.apiKey);
    expect(serialized).not.toContain(TEST_CONFIG.checksumKey);

    const duplicateAdapter = new PayosHttpAdapter({
      ...TEST_CONFIG,
      httpClient: createMockHttpClient(async () => ({
        data: { code: '231', desc: 'Đơn hàng đã tồn tại' },
      })),
    });

    await expect(
      duplicateAdapter.createPaymentLink({
        orderCode: 1234567890123,
        amount: 150_000,
        description: 'DH7890123',
        returnUrl: 'https://cinema.local/return',
        cancelUrl: 'https://cinema.local/cancel',
        expiredAt: 1_900_000_000,
      }),
    ).rejects.toMatchObject({ kind: 'duplicate', providerCode: '231' });

    const authConfigAdapter = new PayosHttpAdapter({
      ...TEST_CONFIG,
      httpClient: createMockHttpClient(async () => {
        throw new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', undefined, undefined, {
          status: 401,
          statusText: 'Unauthorized',
          headers: new AxiosHeaders(),
          config: { headers: new AxiosHeaders() },
          data: { code: '401', desc: 'Invalid credentials' },
        });
      }),
    });

    await expect(
      authConfigAdapter.createPaymentLink({
        orderCode: 1234567890123,
        amount: 150_000,
        description: 'DH7890123',
        returnUrl: 'https://cinema.local/return',
        cancelUrl: 'https://cinema.local/cancel',
        expiredAt: 1_900_000_000,
      }),
    ).rejects.toMatchObject({ kind: 'config', httpStatus: 401 });
  });
});
