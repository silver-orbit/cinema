import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppException } from '../src/errors';
import { createRateLimit } from '../src/middlewares/rate-limit';
import { createRedis, redisRateLimitStore, type RedisClient } from '../src/redis';
import { silentLogger } from './helpers';

const servers: Server[] = [];

async function serve(app: express.Express): Promise<string> {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  servers.push(server);
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

afterAll(async () => {
  await Promise.all(
    servers.map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
        }),
    ),
  );
});

const errorHandler: express.ErrorRequestHandler = (err, _req, res, next) => {
  if (!(err instanceof AppException)) return next(err);
  res.status(429).json({ code: err.code, retryAfterSeconds: err.retryAfterSeconds });
};

describe('createRateLimit in memory', () => {
  let baseUrl: string;

  beforeAll(async () => {
    const app = express();
    app.get(
      '/by-user',
      createRateLimit({
        name: 'by-user',
        limit: 2,
        windowMs: 30_000,
        key: (req) => String(req.headers['x-user']),
      }),
      (_req, res) => void res.send('ok'),
    );
    app.get('/by-ip', createRateLimit({ name: 'by-ip', limit: 1 }), (_req, res) => {
      res.send('ok');
    });
    app.use(errorHandler);
    baseUrl = await serve(app);
  });

  const get = (path: string, user?: string) =>
    fetch(`${baseUrl}${path}`, { headers: user ? { 'x-user': user } : {} });

  it('counts each key separately and reports the window as Retry-After', async () => {
    expect((await get('/by-user', 'a')).status).toBe(200);
    expect((await get('/by-user', 'a')).status).toBe(200);

    const limited = await get('/by-user', 'a');
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ code: 'TOO_MANY_REQUESTS', retryAfterSeconds: 30 });

    expect((await get('/by-user', 'b')).status).toBe(200);
  });

  it('counts by IP by default', async () => {
    expect((await get('/by-ip')).status).toBe(200);
    expect((await get('/by-ip')).status).toBe(429);
  });
});

describe('createRateLimit in Redis', () => {
  const client = createRedis(
    { REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379' },
    silentLogger,
  );
  // A fresh prefix per run, so counters of an earlier run do not leak in.
  const service = `test-${randomBytes(4).toString('hex')}`;
  const store = redisRateLimitStore(client, service, silentLogger);
  let baseUrl: string;
  let secondUrl: string;

  beforeAll(async () => {
    await client.connect();
    const app = express();
    // Same key, two names: each must keep its own counter.
    app.get('/a', createRateLimit({ name: 'a', limit: 1, store }), (_req, res) => {
      res.send('ok');
    });
    app.get('/b', createRateLimit({ name: 'b', limit: 1, store }), (_req, res) => {
      res.send('ok');
    });
    app.use(errorHandler);
    baseUrl = await serve(app);

    const secondApp = express();
    secondApp.get('/a', createRateLimit({ name: 'a', limit: 1, store }), (_req, res) => {
      res.send('ok');
    });
    secondApp.use(errorHandler);
    secondUrl = await serve(secondApp);
  });

  afterAll(async () => {
    if (!client.isOpen) return;
    try {
      const keys = await client.keys(`${service}:*`);
      if (keys.length > 0) await client.del(keys);
    } finally {
      await client.close();
    }
  });

  it('keeps one counter per name, under <service>:rl:<name>:', async () => {
    expect((await fetch(`${baseUrl}/a`)).status).toBe(200);
    expect((await fetch(`${baseUrl}/b`)).status).toBe(200);
    expect((await fetch(`${secondUrl}/a`)).status).toBe(429);

    const keys = await client.keys(`${service}:rl:*`);
    expect(keys.map((key) => key.split(':').slice(0, 3).join(':')).sort()).toEqual([
      `${service}:rl:a`,
      `${service}:rl:b`,
    ]);
  });
});

describe('createRateLimit when Redis fails', () => {
  const failure = new Error('connection lost');
  const warn = vi.fn<typeof silentLogger.warn>();
  let baseUrl: string;

  beforeAll(async () => {
    const broken = {
      sendCommand: () => Promise.reject(failure),
    } as unknown as RedisClient;
    const logger = silentLogger.child({});
    logger.warn = warn;

    const app = express();
    app.get(
      '/',
      createRateLimit({
        name: 'broken',
        limit: 1,
        store: redisRateLimitStore(broken, 'test', logger),
      }),
      (_req, res) => void res.send('ok'),
    );
    baseUrl = await serve(app);
  });

  it('lets requests through and logs a warning', async () => {
    expect((await fetch(baseUrl)).status).toBe(200);
    expect((await fetch(baseUrl)).status).toBe(200);
    expect(warn).toHaveBeenCalledWith(
      { err: expect.objectContaining({ cause: failure }) as unknown, rateLimit: 'broken' },
      expect.stringContaining('allowing request'),
    );
  });
});

describe('Redis rate-limit store initialization', () => {
  it('retries a failed script load once for concurrent requests', async () => {
    const sendCommand = vi.fn(async ([command]: string[]) =>
      command === 'SCRIPT' ? 'sha' : [1, 1000],
    );
    sendCommand.mockRejectedValueOnce(new Error('connection lost'));
    const client = { sendCommand } as unknown as RedisClient;
    const { store } = redisRateLimitStore(client, 'test', silentLogger)('recovering');
    const options = { windowMs: 1000 } as Parameters<NonNullable<typeof store.init>>[0];

    await expect(store.init?.(options)).rejects.toThrow('connection lost');
    const hits = await Promise.all([store.increment('a'), store.increment('b')]);
    expect(hits.map(({ totalHits }) => totalHits)).toEqual([1, 1]);
    expect(hits.every(({ resetTime }) => resetTime instanceof Date)).toBe(true);
    expect(sendCommand.mock.calls.filter(([[command]]) => command === 'SCRIPT')).toHaveLength(4);
  });
});
