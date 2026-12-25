import { createHmac } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { describe, expect, it, afterEach } from 'vitest';
import {
  derivePayosOrderCode,
  formatPayosDescription,
  interpretPayosLinkState,
} from '@/providers/payos/payos.mapper';
import {
  signPayosPaymentRequest,
  signPayosResponseData,
  verifyPayosResponseSignature,
} from '@/providers/payos/payos.signature';
import { PayosAdapter } from '@/providers/payos';
import { envSchema } from '@/config';
import { TEST_API_SERVICE_PUBLIC_KEY } from '../helpers';

const TEST_CONFIG = {
  clientId: 'test-client-id-secret',
  apiKey: 'test-api-key-secret',
  checksumKey: 'test-checksum-key-secret',
  returnUrl: 'https://cinema.local/return',
  cancelUrl: 'https://cinema.local/cancel',
  checkoutBaseUrl: 'https://pay.payos.vn/web',
  timeoutMs: 3000,
};

function signedSuccessEnvelope<T extends Record<string, unknown>>(data: T) {
  return {
    code: '00',
    desc: 'success',
    data,
    signature: signPayosResponseData(data, TEST_CONFIG.checksumKey),
  };
}

describe('PayOS signature, deterministic codes & state interpretation', () => {
  it('floors the effective checkout deadline without extending a partial second', () => {
    const adapter = new PayosAdapter({ ...TEST_CONFIG, baseUrl: 'https://example.org' });
    const expiresAt = new Date('2026-12-20T20:00:00.800Z');
    expect(adapter.checkoutDeadline(expiresAt)).toEqual(new Date('2026-12-20T20:00:00.000Z'));
    expect(() =>
      adapter.prepareAttempt({
        orderId: 'order',
        amount: 100,
        attempt: 0,
        expiresAt,
        now: new Date('2026-12-20T20:00:00.100Z'),
      }),
    ).toThrow('Invalid payment deadline');
  });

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

const servers: ReturnType<typeof createServer>[] = [];
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => {
      server.closeAllConnections();
      server.close();
      return once(server, 'close');
    }),
  );
});
async function local(
  handler: (req: IncomingMessage, res: ServerResponse) => void,
  timeoutMs = 3000,
) {
  const server = createServer(handler);
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP listener');
  return new PayosAdapter({
    ...TEST_CONFIG,
    baseUrl: 'http://127.0.0.1:' + address.port,
    timeoutMs,
  });
}
const input = {
  orderId: 'abc',
  paymentId: 'payment',
  reference: '1234567890123',
  amount: 150000,
  expiresAt: new Date(1900000000000),
  now: new Date(1800000000000),
};
const data = {
  orderCode: Number(input.reference),
  paymentLinkId: 'provider-id',
  amount: input.amount,
  status: 'PENDING',
  checkoutUrl: 'https://example.org/pay',
};

describe('PayOS adapter over HTTP', () => {
  it('rejects missing channel credentials before starting', () => {
    expect(
      envSchema.safeParse({
        DATABASE_URL: 'postgres://localhost/test',
        API_SERVICE_PUBLIC_KEY: TEST_API_SERVICE_PUBLIC_KEY,
        PAYMENT_PROVIDER: 'payos',
        PAYOS_RETURN_URL: TEST_CONFIG.returnUrl,
        PAYOS_CANCEL_URL: TEST_CONFIG.cancelUrl,
      }).success,
    ).toBe(false);
  });
  it('signs a checkout using the saved reference, configured URLs and seconds', async () => {
    let body: Record<string, unknown> = {};
    let request: IncomingMessage | undefined;
    const adapter = await local(async (req, res) => {
      request = req;
      let text = '';
      for await (const chunk of req) text += chunk;
      body = JSON.parse(text) as Record<string, unknown>;
      res.end(JSON.stringify(signedSuccessEnvelope(data)));
    });
    const link = await adapter.createLink(input);
    expect(request?.url).toBe('/v2/payment-requests');
    expect(request?.method).toBe('POST');
    expect(request?.headers['x-client-id']).toBe(TEST_CONFIG.clientId);
    expect(request?.headers['x-api-key']).toBe(TEST_CONFIG.apiKey);
    const signed = {
      orderCode: data.orderCode,
      description: 'DH7890123',
      amount: data.amount,
      returnUrl: TEST_CONFIG.returnUrl,
      cancelUrl: TEST_CONFIG.cancelUrl,
    };
    expect(body).toEqual({
      ...signed,
      expiredAt: 1900000000,
      signature: signPayosPaymentRequest(signed, TEST_CONFIG.checksumKey),
    });
    expect(link).toMatchObject({
      providerRef: data.paymentLinkId,
      reference: input.reference,
      state: 'pending',
      checkoutUrl: data.checkoutUrl,
    });
    expect(adapter.prepareAttempt({ ...input, attempt: 0 }).reference).toBe(
      String(derivePayosOrderCode(input.orderId)),
    );
    for (const expiresAt of [new Date(input.now.getTime() + 1), new Date(2147483648000)]) {
      expect(() => adapter.prepareAttempt({ ...input, attempt: 0, expiresAt })).toThrow(
        'Invalid payment deadline',
      );
      await expect(adapter.createLink({ ...input, expiresAt })).rejects.toMatchObject({
        kind: 'expired',
      });
    }
  });
  it.each(['GET', 'POST'])(
    'rejects missing, invalid and tampered %s signatures',
    async (method) => {
      const valid = signedSuccessEnvelope({ ...data, id: 'id' });
      const replies = [
        { ...valid, signature: undefined },
        { ...valid, signature: 'wrong' },
        { ...valid, data: { ...valid.data, amount: 1 } },
      ];
      const adapter = await local((_, res) => res.end(JSON.stringify(replies.shift())));
      for (let i = 0; i < 3; i++) {
        await expect(
          method === 'GET' ? adapter.findLink(input.reference) : adapter.createLink(input),
        ).rejects.toThrow('signature');
      }
    },
  );
  it('maps signed lookup data and derives a URL only for lookup', async () => {
    const rows = [
      {
        id: 'a/b',
        status: 'PAID',
        amountPaid: data.amount,
        amountRemaining: 0,
        transactions: [{ amount: data.amount }],
      },
      { id: 'abc', status: 'UNRECOGNIZED', amountPaid: null },
    ];
    const adapter = await local((_, res) =>
      res.end(
        JSON.stringify(
          signedSuccessEnvelope({
            amount: data.amount,
            orderCode: data.orderCode,
            ...rows.shift(),
          }),
        ),
      ),
    );
    expect(await adapter.findLink(input.reference)).toMatchObject({
      state: 'paid',
      amountPaid: data.amount,
      amountRemaining: 0,
      checkoutUrl: TEST_CONFIG.checkoutBaseUrl + '/a%2Fb',
    });
    expect(await adapter.findLink(input.reference)).toMatchObject({ state: 'unknown' });
    await expect(adapter.createLink(input)).rejects.toMatchObject({ kind: 'unavailable' });
  });
  it('distinguishes a 200 lookup miss from HTTP 404 and POST errors', async () => {
    const responses = [200, 404, 200];
    const adapter = await local((_, res) => {
      res.statusCode = responses.shift()!;
      res.end(JSON.stringify({ code: '101' }));
    });
    expect(await adapter.findLink(input.reference)).toBeNull();
    await expect(adapter.findLink(input.reference)).rejects.toMatchObject({ kind: 'rejected' });
    await expect(adapter.createLink(input)).rejects.toMatchObject({ kind: 'rejected' });
  });
  it.each([
    [200, '231', 'duplicate'],
    [401, '401', 'config'],
    [200, '20', 'config'],
    [200, '99', 'rejected'],
  ] as const)('maps %i code %s without credentials', async (status, code, kind) => {
    const adapter = await local((_, res) => {
      res.statusCode = status;
      res.end(JSON.stringify({ code, desc: TEST_CONFIG.apiKey }));
    });
    const err = await adapter.createLink(input).catch((e: unknown) => e);
    expect(err).toMatchObject({ kind });
    expect(JSON.stringify(err)).not.toContain('secret');
    expect(err).not.toHaveProperty('cause');
  });
  it('maps VietQR fields from the create response into a qr payload', async () => {
    const qrFields = {
      qrCode:
        '00020101021238570010A0000007270127000697042201131234567890208QRIBFTTA530370454061500005802VN6304AAAA',
      bin: '970422',
      accountNumber: '1234567890',
      accountName: 'CVA CINEMA',
      description: 'DH7890123',
    };
    const adapter = await local((_, res) =>
      res.end(JSON.stringify(signedSuccessEnvelope({ ...data, ...qrFields }))),
    );
    const link = await adapter.createLink(input);
    expect(link.qr).toEqual({
      format: 'vietqr',
      data: qrFields.qrCode,
      bankBin: '970422',
      accountNumber: '1234567890',
      accountName: 'CVA CINEMA',
      transferNote: 'DH7890123',
    });
  });

  it('returns no qr when the create response lacks qrCode or on lookup', async () => {
    const adapter = await local((_, res) =>
      res.end(JSON.stringify(signedSuccessEnvelope({ ...data, id: 'lookup-id' }))),
    );
    expect((await adapter.createLink(input)).qr).toBeUndefined();
    // GET lookups never carry bank details even if the provider echoes them.
    expect((await adapter.findLink(input.reference))?.qr).toBeUndefined();
  });

  it('bounds the request and strips the underlying Axios error', async () => {
    const adapter = await local(() => {}, 100);
    await expect(adapter.createLink(input)).rejects.toMatchObject({ kind: 'timeout', meta: {} });
  });

  it('cancels a PayOS link then re-fetches via GET to confirm final state and amountPaid', async () => {
    const seen: { method?: string; url?: string; body?: unknown }[] = [];
    const adapter = await local(async (req, res) => {
      let text = '';
      for await (const chunk of req) text += chunk;
      seen.push({
        method: req.method,
        url: req.url,
        body: text ? (JSON.parse(text) as unknown) : undefined,
      });
      if (req.method === 'POST') {
        res.end(
          JSON.stringify(
            signedSuccessEnvelope({
              id: 'link-cancel-1',
              orderCode: data.orderCode,
              amount: data.amount,
              amountPaid: 0,
              amountRemaining: data.amount,
              status: 'CANCELLED',
            }),
          ),
        );
        return;
      }
      res.end(
        JSON.stringify(
          signedSuccessEnvelope({
            id: 'link-cancel-1',
            orderCode: data.orderCode,
            amount: data.amount,
            amountPaid: 0,
            amountRemaining: data.amount,
            status: 'CANCELLED',
            transactions: [],
          }),
        ),
      );
    });

    const cancelled = await adapter.cancelLink(input.reference, 'Order cancelled');
    expect(seen).toEqual([
      {
        method: 'POST',
        url: `/v2/payment-requests/${data.orderCode}/cancel`,
        body: { cancellationReason: 'Order cancelled' },
      },
      {
        method: 'GET',
        url: `/v2/payment-requests/${data.orderCode}`,
        body: undefined,
      },
    ]);
    expect(cancelled).toMatchObject({
      providerRef: 'link-cancel-1',
      state: 'failed',
      amountPaid: 0,
      amountRemaining: data.amount,
    });
  });

  it('re-fetches via GET even when PayOS rejects cancel because link was already paid or absent', async () => {
    let step = 0;
    const adapter = await local((req, res) => {
      step++;
      if (req.method === 'POST') {
        res.end(JSON.stringify({ code: step <= 2 ? '211' : '101', desc: 'Cannot cancel' }));
        return;
      }
      if (step === 2) {
        res.end(
          JSON.stringify(
            signedSuccessEnvelope({
              id: 'link-already-paid',
              orderCode: data.orderCode,
              amount: data.amount,
              amountPaid: data.amount,
              amountRemaining: 0,
              status: 'PAID',
              transactions: [{ amount: data.amount, reference: 'FT99' }],
            }),
          ),
        );
        return;
      }
      res.end(JSON.stringify({ code: '101', desc: 'Not found' }));
    });

    expect(await adapter.cancelLink(input.reference)).toMatchObject({
      state: 'paid',
      amountPaid: data.amount,
    });
    expect(await adapter.cancelLink(input.reference)).toBeNull();
  });
});
