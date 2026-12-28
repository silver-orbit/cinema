import { AiClient } from '@/clients';
import {
  importServicePublicKey,
  requireServiceToken,
  ServiceUnavailableException,
} from '@repo/backend';
import type { ChatBody } from '@repo/contracts';
import { serve } from '@test/support/helpers';
import express, { type RequestHandler } from 'express';
import { generateKeyPairSync } from 'node:crypto';
import { text } from 'node:stream/consumers';
import { describe, expect, it, vi } from 'vitest';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const dailyLimits = { perUser: 100, total: 1000 };
const body: ChatBody = { conversationId: '7f3a29a6-b4b0-4542-a0e1-d3d46bf2e93a', text: 'hi' };

async function connect(handler: RequestHandler, timeoutMs = 5000) {
  const app = express();
  app.use(express.json());
  app.get('/health', (_req, res) => void res.json({ status: 'ok' }));
  app.post(
    '/internal/chat',
    requireServiceToken({
      audience: 'ai',
      scope: 'chat:create',
      trustedKeys: {
        api: importServicePublicKey(
          publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
        ),
      },
    }),
    handler,
  );
  const servicePrivateKey = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
  return new AiClient({ baseUrl: await serve(app), timeoutMs, servicePrivateKey, dailyLimits });
}

const open = (client: AiClient, signal = new AbortController().signal) =>
  client.open({ userId: 'user-1', body, signal, requestId: 'req-1' });

describe('AiClient', () => {
  it('signs the call, forwards the request id and returns the stream', async () => {
    const seen = vi.fn();
    const client = await connect((req, res) => {
      seen(req.body, req.header('x-request-id'));
      res.write('data: 1\n\n');
      res.end('data: 2\n\n');
    });

    expect(await text(await open(client))).toBe('data: 1\n\ndata: 2\n\n');
    expect(seen).toHaveBeenCalledWith({ ...body, userId: 'user-1' }, 'req-1');
  });

  it('answers 503 when the service fails', async () => {
    const client = await connect((_req, res) => void res.status(500).end());
    await expect(open(client)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('answers 503 when the service is unreachable', async () => {
    const servicePrivateKey = privateKey
      .export({ format: 'der', type: 'pkcs8' })
      .toString('base64');
    const client = new AiClient({
      baseUrl: 'http://127.0.0.1:1',
      timeoutMs: 1000,
      servicePrivateKey,
      dailyLimits,
    });
    await expect(open(client)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('gives up after the timeout', async () => {
    const client = await connect(() => undefined, 50);
    await expect(open(client)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('disconnects from the service when the caller aborts', async () => {
    const closed = vi.fn();
    const client = await connect((_req, res) => {
      res.once('close', closed);
      res.write('data: 1\n\n');
    });
    const caller = new AbortController();
    const stream = await open(client, caller.signal);
    stream.once('error', () => undefined);

    caller.abort();

    await vi.waitFor(() => expect(closed).toHaveBeenCalled());
  });

  it('reports whether the service is awake', async () => {
    const awake = await connect(() => undefined);
    expect(await awake.isReady()).toBe(true);
    const servicePrivateKey = privateKey
      .export({ format: 'der', type: 'pkcs8' })
      .toString('base64');
    const asleep = new AiClient({
      baseUrl: 'http://127.0.0.1:1',
      timeoutMs: 1000,
      servicePrivateKey,
      dailyLimits,
    });
    expect(await asleep.isReady()).toBe(false);
  });
});
