import { useTestDb } from '@test/support/database';
import { signInAs } from '@test/support/factories/sessions';
import { createTestApp, serve } from '@test/support/helpers';
import { ErrorResponse, SuccessResponse } from '@repo/contracts';
import express, { type Request } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

const PATH = '/api/v1/ai/conversations';
const conversation = {
  id: '7f3a29a6-b4b0-4542-a0e1-d3d46bf2e93a',
  title: 'Tối nay có phim gì?',
  updatedAt: '2026-12-25T08:00:00.000Z',
};
const message = {
  id: randomUUID(),
  role: 'assistant',
  parts: [{ type: 'text', text: 'Có. [s1]' }],
  status: 'completed',
  createdAt: '2026-12-25T08:00:01.000Z',
};

describe('/ai/conversations', () => {
  const ctx = useTestDb();

  /** An `ai` that knows one conversation and records who asked. */
  async function setup() {
    const seen: { method: string; userId: unknown; body: unknown }[] = [];
    const ai = express();
    ai.use(express.json());
    const base = '/internal/conversations';
    const answer = (req: Request, data: unknown) => {
      seen.push({ method: req.method, userId: req.query.userId, body: req.body });
      return SuccessResponse.of(data);
    };
    ai.get(base, (req, res) => {
      const { page, limit } = req.query;
      const data = { items: [conversation], page: Number(page), limit: Number(limit), total: 1 };
      res.json(answer(req, data));
    });
    ai.use(`${base}/:id`, (req, res, next) =>
      req.params.id === conversation.id
        ? next()
        : void res.status(404).json(new ErrorResponse('NOT_FOUND', 'Conversation not found')),
    );
    ai.get(
      `${base}/:id`,
      (req, res) => void res.json(answer(req, { ...conversation, messages: [message] })),
    );
    ai.patch(
      `${base}/:id`,
      (req, res) => void res.json(answer(req, { ...conversation, ...req.body })),
    );
    ai.delete(`${base}/:id`, (req, res) => void res.json(answer(req, null)));
    const app = createTestApp({ db: ctx.db, env: { AI_URL: await serve(ai) } });
    const customer = await signInAs(ctx.db, 'customer');
    const call = (method: 'get' | 'patch' | 'delete', path = '', body?: object) =>
      request(app)
        [method](PATH + path)
        .set('authorization', customer.authorization)
        .send(body);
    return { app, customer, call, seen };
  }

  it('lists my conversations as a page', async () => {
    const { call, customer, seen } = await setup();
    const res = await call('get', '?page=2&limit=5');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({ data: [conversation], meta: { page: 2, limit: 5, total: 1 } });
    expect(seen[0]?.userId).toBe(customer.id);
  });

  it('reads one conversation', async () => {
    const { call } = await setup();
    const res = await call('get', `/${conversation.id}`);
    expect(res.body.data).toEqual({ ...conversation, messages: [message] });
  });

  it('renames and deletes in the name of the signed-in user', async () => {
    const { call, customer, seen } = await setup();
    const renamed = await call('patch', `/${conversation.id}`, { title: ' Cuối tuần ' });
    const deleted = await call('delete', `/${conversation.id}`);
    expect(renamed.body.data.title).toBe('Cuối tuần');
    expect([deleted.status, deleted.text]).toEqual([204, '']);
    expect(seen).toMatchObject([
      { method: 'PATCH', userId: customer.id, body: { title: 'Cuối tuần' } },
      { method: 'DELETE', userId: customer.id },
    ]);
  });

  it('cannot be asked for another user', async () => {
    const { call, customer, seen } = await setup();
    await call('get', `?userId=${randomUUID()}`);
    expect(seen.map(({ userId }) => userId)).toEqual([customer.id]);
  });

  it.each(['get', 'patch', 'delete'] as const)(
    'answers 404 to %s an unknown id',
    async (method) => {
      const { call } = await setup();
      const res = await call(method, `/${randomUUID()}`, { title: 'x' });
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('NOT_FOUND');
    },
  );

  it('rejects an empty title and a malformed id', async () => {
    const { call } = await setup();
    expect((await call('patch', `/${conversation.id}`, { title: ' ' })).status).toBe(400);
    expect((await call('get', '/abc')).status).toBe(400);
  });

  it('needs a session that is still alive', async () => {
    const { app, call, customer } = await setup();
    expect((await request(app).get(PATH)).status).toBe(401);
    await ctx.db('auth_sessions').where({ user_id: customer.id }).delete();
    expect((await call('get')).status).toBe(401);
  });

  it('answers 503 when the assistant is down', async () => {
    const app = createTestApp({ db: ctx.db, env: { AI_URL: 'http://127.0.0.1:1' } });
    const { authorization } = await signInAs(ctx.db, 'customer');
    expect((await request(app).get(PATH).set('authorization', authorization)).status).toBe(503);
  });
});
