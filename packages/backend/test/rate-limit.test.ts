import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRateLimit } from '../src/middlewares/rate-limit';
import { AppException } from '../src/errors';

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = express();
  // Two requests per user per window, counted by a header instead of the IP.
  app.get(
    '/by-user',
    createRateLimit({ limit: 2, windowMs: 30_000, key: (req) => String(req.headers['x-user']) }),
    (_req, res) => void res.send('ok'),
  );
  app.get('/by-ip', createRateLimit({ limit: 1 }), (_req, res) => void res.send('ok'));
  const errorHandler: express.ErrorRequestHandler = (err, _req, res, next) => {
    if (!(err instanceof AppException)) return next(err);
    res.status(429).json({ code: err.code, retryAfterSeconds: err.retryAfterSeconds });
  };
  app.use(errorHandler);

  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

const get = (path: string, user?: string) =>
  fetch(`${baseUrl}${path}`, { headers: user ? { 'x-user': user } : {} });

describe('createRateLimit', () => {
  it('counts each key separately and reports the window as Retry-After', async () => {
    expect((await get('/by-user', 'a')).status).toBe(200);
    expect((await get('/by-user', 'a')).status).toBe(200);

    const limited = await get('/by-user', 'a');
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ code: 'TOO_MANY_REQUESTS', retryAfterSeconds: 30 });

    expect((await get('/by-user', 'b')).status).toBe(200);
  });

  it('counts by IP by default, separately for each limiter', async () => {
    expect((await get('/by-ip')).status).toBe(200);
    expect((await get('/by-ip')).status).toBe(429);
  });
});
