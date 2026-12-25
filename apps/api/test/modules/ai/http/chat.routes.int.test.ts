import { useTestDb } from '@test/support/database';
import { signInAs } from '@test/support/factories/sessions';
import { createTestApp, serve, TEST_REDIS_URL, testEnv } from '@test/support/helpers';
import { createLogger } from '@repo/backend';
import { createRedis } from '@repo/backend/redis';
import express, { type RequestHandler } from 'express';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const PATH = '/api/v1/ai/chat';
const body = { conversationId: randomUUID(), text: 'Tối nay có phim gì?' };

const answer: RequestHandler = (_req, res) => {
  res.set('Content-Type', 'text/event-stream');
  res.end('data: {"type":"text-delta","id":"1","delta":"Có"}\n\ndata: [DONE]\n\n');
};

const redis = createRedis({ REDIS_URL: TEST_REDIS_URL }, createLogger(testEnv(), 'api'));

describe('/ai', () => {
  const ctx = useTestDb();
  beforeAll(async () => void (await redis.connect()));
  afterAll(() => redis.close());
  beforeEach(async () => void (await redis.del('api:ai:day:all')));

  async function setup(handler: RequestHandler = answer) {
    const ai = express();
    ai.post('/internal/chat', handler);
    ai.get('/health', (_req, res) => void res.json({ status: 'ok' }));
    const app = createTestApp({ db: ctx.db, redis, env: { AI_URL: await serve(ai) } });
    const customer = await signInAs(ctx.db, 'customer');
    const ask = (authorization = customer.authorization) =>
      request(app).post(PATH).set('authorization', authorization).send(body);
    return { app, customer, ask };
  }

  it('relays the stream without compression or buffering', async () => {
    const { ask } = await setup();

    const res = await ask().set('Accept-Encoding', 'gzip');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.headers['cache-control']).toBe('no-cache, no-transform');
    expect(res.headers['x-accel-buffering']).toBe('no');
    expect(res.headers['content-encoding']).toBeUndefined();
    expect(res.text).toContain('data: [DONE]');
  });

  it('sends each chunk as soon as it arrives', async () => {
    let finish = () => {};
    const { app, customer } = await setup((_req, res) => {
      res.write('data: first\n\n');
      finish = () => res.end('data: last\n\n');
    });
    const response = await fetch(`${await serve(app)}${PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: customer.authorization },
      body: JSON.stringify(body),
    });
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();

    // The service has not finished yet, so this resolves only when nothing buffers.
    expect((await reader.read()).value).toBe('data: first\n\n');
    finish();
    expect((await reader.read()).value).toBe('data: last\n\n');
  });

  it('disconnects from the service when the browser leaves', async () => {
    const closed = vi.fn();
    const { app, customer } = await setup((_req, res) => {
      res.once('close', closed);
      res.write('data: first\n\n');
    });
    const browser = new AbortController();
    const response = await fetch(`${await serve(app)}${PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: customer.authorization },
      body: JSON.stringify(body),
      signal: browser.signal,
    });
    await response.body!.getReader().read();

    browser.abort();

    await vi.waitFor(() => expect(closed).toHaveBeenCalled());
  });

  it('needs a signed-in user', async () => {
    const { app } = await setup();
    expect((await request(app).post(PATH).send(body)).status).toBe(401);
  });

  it('rejects a session that was signed out', async () => {
    const { ask, customer } = await setup();
    await ctx.db('auth_sessions').where({ user_id: customer.id }).delete();
    expect((await ask()).status).toBe(401);
  });

  it('validates the conversation', async () => {
    const { app, customer } = await setup();
    const res = await request(app)
      .post(PATH)
      .set('authorization', customer.authorization)
      .send({ ...body, text: ' ' });
    expect(res.status).toBe(400);
  });

  it('limits questions per minute for each user', async () => {
    const { ask } = await setup();
    for (let i = 0; i < 5; i++) expect((await ask()).status).toBe(200);

    const limited = await ask();
    expect(limited.status).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();

    const other = await signInAs(ctx.db, 'customer');
    expect((await ask(other.authorization)).status).toBe(200);
  });

  it('answers 503 as JSON when the service is down', async () => {
    const { ask } = await setup((_req, res) => void res.status(500).end());
    const res = await ask();
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ success: false, code: 'SERVICE_UNAVAILABLE' });
  });

  it('answers 404 for the conversation of someone else and does not count it', async () => {
    const { ask, customer } = await setup((_req, res) => void res.status(404).end());
    const res = await ask();
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('NOT_FOUND');
    expect(await redis.get(`api:ai:day:${customer.id}`)).toBe('0');
  });

  it('only tells whether the assistant is ready', async () => {
    const { app, customer } = await setup();
    const res = await request(app)
      .get('/api/v1/ai/status')
      .set('authorization', customer.authorization);
    expect(res.body.data).toEqual({ ready: true });
  });

  const usedBy = async (userId: string) => Number(await redis.get(`api:ai:day:${userId}`));

  it('does not count a question when the service is down', async () => {
    const { ask, customer } = await setup((_req, res) => void res.status(500).end());
    expect((await ask()).status).toBe(503);
    expect(await usedBy(customer.id)).toBe(0);
  });

  it('does not count a question that ends in an error without any text', async () => {
    const { ask, customer } = await setup((_req, res) => {
      res.set('Content-Type', 'text/event-stream');
      res.end('data: {"type":"error","errorText":"An error occurred."}\n\ndata: [DONE]\n\n');
    });

    const res = await ask();

    expect(res.status).toBe(200);
    expect(res.text).toContain('"type":"error"');
    expect(res.text).toContain('data: [DONE]');
    expect(await usedBy(customer.id)).toBe(0);
  });

  it('counts an answered question once', async () => {
    const { ask, customer } = await setup();
    await ask();
    expect(await usedBy(customer.id)).toBe(1);
  });

  it('gives the question back when the service dies before any text', async () => {
    const { app, customer } = await setup((_req, res) => {
      res.write('data: {"type":"start"}\n\n', () => res.destroy());
    });
    const response = await fetch(`${await serve(app)}${PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: customer.authorization },
      body: JSON.stringify(body),
    });
    await expect(response.text()).rejects.toThrow();
    await vi.waitFor(async () => expect(await usedBy(customer.id)).toBe(0));
  });

  it('counts a question that the customer stops before any text', async () => {
    const closed = vi.fn();
    const { app, customer } = await setup((_req, res) => {
      res.once('close', closed);
      res.write('data: {"type":"start"}\n\n');
    });
    const browser = new AbortController();
    const response = await fetch(`${await serve(app)}${PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: customer.authorization },
      body: JSON.stringify(body),
      signal: browser.signal,
    });
    await response.body!.getReader().read();

    browser.abort();

    await vi.waitFor(() => expect(closed).toHaveBeenCalled());
    expect(await usedBy(customer.id)).toBe(1);
  });

  it('refuses to spend money when questions cannot be counted', async () => {
    const called = vi.fn();
    const ai = express();
    ai.post('/internal/chat', called);
    const down = createRedis({ REDIS_URL: 'redis://127.0.0.1:1' }, createLogger(testEnv(), 'api'));
    const app = createTestApp({ db: ctx.db, redis: down, env: { AI_URL: await serve(ai) } });
    const { authorization } = await signInAs(ctx.db, 'customer');

    const res = await request(app).post(PATH).set('authorization', authorization).send(body);

    expect(res.status).toBe(503);
    expect(called).not.toHaveBeenCalled();
  });

  it('needs a signed-in user to read the status', async () => {
    const { app } = await setup();
    expect((await request(app).get('/api/v1/ai/status')).status).toBe(401);
  });
});
