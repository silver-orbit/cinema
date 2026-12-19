import { generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  GatewayTimeoutException,
  ServiceCallException,
  importServicePublicKey,
  requireServiceToken,
} from '@repo/backend';
import express from 'express';
import { PaymentClient } from '@/modules/payment';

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

  it('signs a service token, forwards x-request-id, and parses the payment response', async () => {
    const keys = createKeys();
    let receivedBody: unknown;
    let receivedRequestId: string | undefined;

    const app = express();
    app.use(express.json());
    app.post(
      '/api/v1/payments',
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
            status: 'pending',
            checkoutUrl: 'https://pay.payos.vn/web/0195f1b23c4d7e8f9a0b1c2d3e4f5a6b',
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
      servicePrivateKey: keys.privateBase64,
    });

    const result = await client.createLink({
      orderId: '0195f1b2-0000-7000-8000-000000000001',
      amount: 120_000,
      expiresAt: '2026-12-19T10:05:00.000Z',
      requestId: 'req-123',
    });

    expect(receivedRequestId).toBe('req-123');
    expect(receivedBody).toEqual({
      orderId: '0195f1b2-0000-7000-8000-000000000001',
      amount: 120_000,
      expiresAt: '2026-12-19T10:05:00.000Z',
    });
    expect(result).toEqual({
      paymentId: '0195f1b2-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
      status: 'pending',
      checkoutUrl: 'https://pay.payos.vn/web/0195f1b23c4d7e8f9a0b1c2d3e4f5a6b',
    });
  });

  it('propagates ServiceCallException on structured error responses', async () => {
    const keys = createKeys();
    const app = express();
    app.use(express.json());
    app.post(
      '/api/v1/payments',
      requireServiceToken({
        audience: 'payment',
        scope: 'payments:create',
        trustedKeys: { api: importServicePublicKey(keys.publicBase64) },
      }),
      (_req, res) => {
        res.status(409).json({
          success: false,
          message: 'Payment link expired',
          code: 'PAYMENT.ORDER_EXPIRED',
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
      servicePrivateKey: keys.privateBase64,
    });

    await expect(
      client.createLink({
        orderId: '0195f1b2-0000-7000-8000-000000000001',
        amount: 120_000,
        expiresAt: '2026-12-19T10:05:00.000Z',
      }),
    ).rejects.toBeInstanceOf(ServiceCallException);
  });

  it('throws GatewayTimeoutException when the payment service times out', async () => {
    const keys = createKeys();
    const app = express();
    app.post('/api/v1/payments', (_req, _res) => {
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
      servicePrivateKey: keys.privateBase64,
    });

    await expect(
      client.createLink({
        orderId: '0195f1b2-0000-7000-8000-000000000001',
        amount: 120_000,
        expiresAt: '2026-12-19T10:05:00.000Z',
      }),
    ).rejects.toBeInstanceOf(GatewayTimeoutException);
  });
});
