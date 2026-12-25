import { PaymentClient } from '@/clients';
import {
  GatewayTimeoutException,
  ServiceCallException,
  importServicePublicKey,
  requireServiceToken,
} from '@repo/backend';
import express from 'express';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';

function createKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    privateBase64: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
    publicBase64: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
  };
}

describe('PaymentClient', () => {
  const servers: ReturnType<typeof createServer>[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map(
        (server) =>
          new Promise<void>((resolve, reject) => {
            server.close((err) => (err ? reject(err) : resolve()));
          }),
      ),
    );
  });

  it.each(['pending', 'expired', 'succeeded', 'failed'] as const)(
    'signs requests, forwards x-request-id and maps %s',
    async (status) => {
      const keys = createKeys();
      let receivedBody: unknown;
      let receivedRequestId: string | undefined;

      const app = express();
      app.use(express.json());
      app.post(
        '/api/v1/internal/payments',
        requireServiceToken({
          audience: 'payment',
          scope: 'payments:create',
          trustedKeys: { api: importServicePublicKey(keys.publicBase64) },
        }),
        (req, res) => {
          receivedBody = req.body;
          receivedRequestId = req.header('x-request-id');
          res.json({
            success: true,
            data: {
              paymentId: '0195f1b2-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
              status,
              checkoutUrl: 'https://pay.payos.vn/web/0195f1b23c4d7e8f9a0b1c2d3e4f5a6b',
              qr:
                status === 'pending'
                  ? {
                      format: 'url',
                      data: 'https://pay.payos.vn/web/0195f1b23c4d7e8f9a0b1c2d3e4f5a6b',
                      bankBin: null,
                      accountNumber: null,
                      accountName: null,
                      transferNote: null,
                    }
                  : null,
            },
            message: 'OK',
            timestamp: '2026-12-19T10:00:00.000Z',
          });
        },
      );
      const server = createServer(app);
      servers.push(server);
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const { port } = server.address() as AddressInfo;

      const client = new PaymentClient({
        baseUrl: `http://127.0.0.1:${port}/api/v1`,
        timeoutMs: 2000,
        qrEnabled: true,
        servicePrivateKey: keys.privateBase64,
      });

      const result = await client.createLink({
        orderId: '0195f1b2-0000-7000-8000-000000000001',
        amount: 120_000,
        expiresAt: new Date('2026-12-19T10:05:00.000Z'),
        requestId: 'req-123',
      });

      expect(receivedRequestId).toBe('req-123');
      expect(receivedBody).toEqual({
        orderId: '0195f1b2-0000-7000-8000-000000000001',
        amount: 120_000,
        expiresAt: '2026-12-19T10:05:00.000Z',
      });
      if (status !== 'pending') {
        expect(result).toEqual({ status: status === 'expired' ? 'expired' : 'unavailable' });
        return;
      }
      expect(result).toEqual({
        paymentId: '0195f1b2-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
        status: 'pending',
        checkoutUrl: 'https://pay.payos.vn/web/0195f1b23c4d7e8f9a0b1c2d3e4f5a6b',
        qr: {
          format: 'url',
          data: 'https://pay.payos.vn/web/0195f1b23c4d7e8f9a0b1c2d3e4f5a6b',
          bankBin: null,
          accountNumber: null,
          accountName: null,
          transferNote: null,
        },
      });
    },
  );

  it('returns qr as null when PAYMENT_QR_ENABLED is off', async () => {
    const keys = createKeys();
    const app = express();
    app.use(express.json());
    app.post('/api/v1/internal/payments', (_req, res) => {
      res.json({
        success: true,
        data: {
          paymentId: '0195f1b2-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
          status: 'pending',
          checkoutUrl: 'https://pay.payos.vn/web/0195f1b23c4d7e8f9a0b1c2d3e4f5a6b',
          qr: {
            format: 'vietqr',
            data: '0002010102123857EMV',
            bankBin: '970422',
            accountNumber: '1234567890',
            accountName: 'CVA CINEMA',
            transferNote: 'DH7890123',
          },
        },
        message: 'OK',
        timestamp: '2026-12-19T10:00:00.000Z',
      });
    });
    const server = createServer(app);
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;

    const client = new PaymentClient({
      baseUrl: `http://127.0.0.1:${port}/api/v1`,
      timeoutMs: 2000,
      qrEnabled: false,
      servicePrivateKey: keys.privateBase64,
    });

    await expect(
      client.createLink({
        orderId: '0195f1b2-0000-7000-8000-000000000001',
        amount: 120_000,
        expiresAt: new Date('2026-12-19T10:05:00.000Z'),
      }),
    ).resolves.toEqual({
      paymentId: '0195f1b2-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
      status: 'pending',
      checkoutUrl: 'https://pay.payos.vn/web/0195f1b23c4d7e8f9a0b1c2d3e4f5a6b',
      qr: null,
    });
  });

  it.each([
    ['PAYMENT.ORDER_EXPIRED', 'expired'],
    ['PAYMENT.AMOUNT_MISMATCH', 'amount_mismatch'],
    ['PAYMENT.UNKNOWN', null],
  ] as const)('handles structured payment error %s', async (code, status) => {
    const keys = createKeys();
    const app = express();
    app.use(express.json());
    app.post(
      '/api/v1/internal/payments',
      requireServiceToken({
        audience: 'payment',
        scope: 'payments:create',
        trustedKeys: { api: importServicePublicKey(keys.publicBase64) },
      }),
      (_req, res) => {
        res.status(409).json({
          success: false,
          message: 'Payment error',
          code,
          timestamp: '2026-12-19T10:00:00.000Z',
        });
      },
    );
    const server = createServer(app);
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;

    const client = new PaymentClient({
      baseUrl: `http://127.0.0.1:${port}/api/v1`,
      timeoutMs: 2000,
      qrEnabled: false,
      servicePrivateKey: keys.privateBase64,
    });

    const result = client.createLink({
      orderId: '0195f1b2-0000-7000-8000-000000000001',
      amount: 120_000,
      expiresAt: new Date('2026-12-19T10:05:00.000Z'),
    });
    if (status === null) await expect(result).rejects.toBeInstanceOf(ServiceCallException);
    else await expect(result).resolves.toEqual({ status });
  });

  it('reads the transfer notes of every attempt of an order', async () => {
    const keys = createKeys();
    const orderId = '0195f1b2-0000-7000-8000-000000000001';
    let received: { query: unknown; requestId: string | undefined } | undefined;
    const app = express();
    app.get(
      '/api/v1/internal/payments',
      requireServiceToken({
        audience: 'payment',
        scope: 'payments:read',
        trustedKeys: { api: importServicePublicKey(keys.publicBase64) },
      }),
      (req, res) => {
        received = { query: req.query, requestId: req.header('x-request-id') };
        const data = ['DH7890123', null, 'DH0000042'].map((transferNote) => ({
          paymentId: randomUUID(),
          orderId,
          amount: 120_000,
          status: 'expired',
          provider: 'payos',
          providerRefSuffix: null,
          transferNote,
          createdAt: '2026-12-19T10:00:00.000Z',
          expiresAt: '2026-12-19T10:05:00.000Z',
        }));
        res.json({
          success: true,
          data,
          meta: {
            page: 1,
            limit: 100,
            total: 3,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
          message: 'OK',
          timestamp: '2026-12-19T10:00:00.000Z',
        });
      },
    );
    const server = createServer(app);
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;

    const client = new PaymentClient({
      baseUrl: `http://127.0.0.1:${port}/api/v1`,
      timeoutMs: 2000,
      qrEnabled: false,
      servicePrivateKey: keys.privateBase64,
    });

    await expect(client.transferNotes(orderId, 'req-456')).resolves.toEqual([
      'DH7890123',
      'DH0000042',
    ]);
    expect(received).toEqual({ query: { orderId, limit: '100' }, requestId: 'req-456' });
  });

  it('throws GatewayTimeoutException when the payment service times out', async () => {
    const keys = createKeys();
    const app = express();
    app.post('/api/v1/internal/payments', (_req, _res) => {
      // Intentionally leave response open to trigger timeout.
    });
    const server = createServer(app);
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;

    const client = new PaymentClient({
      baseUrl: `http://127.0.0.1:${port}/api/v1`,
      timeoutMs: 50,
      qrEnabled: false,
      servicePrivateKey: keys.privateBase64,
    });

    await expect(
      client.createLink({
        orderId: '0195f1b2-0000-7000-8000-000000000001',
        amount: 120_000,
        expiresAt: new Date('2026-12-19T10:05:00.000Z'),
      }),
    ).rejects.toBeInstanceOf(GatewayTimeoutException);
  });

  it.each(['cancelled', 'paid', 'unknown'] as const)(
    'signs POST /internal/payments/cancel with payments:cancel, uses a longer timeout than default, and maps %s',
    async (outcome) => {
      const keys = createKeys();
      const orderId = '0195f1b2-0000-7000-8000-000000000001';
      let received: { body: unknown; requestId: string | undefined } | undefined;

      const app = express();
      app.use(express.json());
      app.post(
        '/api/v1/internal/payments/cancel',
        requireServiceToken({
          audience: 'payment',
          scope: 'payments:cancel',
          trustedKeys: { api: importServicePublicKey(keys.publicBase64) },
        }),
        async (req, res) => {
          // Delay longer than default timeoutMs (50ms) to verify dedicated 15s cancel timeout.
          await new Promise((resolve) => setTimeout(resolve, 90));
          received = { body: req.body, requestId: req.header('x-request-id') };
          res.json({
            success: true,
            data: { outcome },
            message: 'OK',
            timestamp: '2026-12-19T10:00:00.000Z',
          });
        },
      );
      const server = createServer(app);
      servers.push(server);
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const { port } = server.address() as AddressInfo;

      const client = new PaymentClient({
        baseUrl: `http://127.0.0.1:${port}/api/v1`,
        timeoutMs: 50,
        qrEnabled: false,
        servicePrivateKey: keys.privateBase64,
      });

      await expect(client.cancel(orderId, 'req-cancel-1')).resolves.toBe(outcome);
      expect(received).toEqual({ body: { orderId }, requestId: 'req-cancel-1' });
    },
  );

  it('returns unknown when POST /internal/payments/cancel fails or is unreachable', async () => {
    const keys = createKeys();
    const client = new PaymentClient({
      baseUrl: 'http://127.0.0.1:1/api/v1',
      timeoutMs: 50,
      qrEnabled: false,
      servicePrivateKey: keys.privateBase64,
    });

    await expect(client.cancel('0195f1b2-0000-7000-8000-000000000001')).resolves.toBe('unknown');
  });
});
