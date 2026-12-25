import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import type { LanguageModel } from 'ai';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestApp, signAsApi, signAsStranger } from '../support/app';
import { brokenModel, wordsModel } from '../support/model';

const PATH = '/api/v1/internal/chat';
const question = { messages: [{ role: 'user', text: 'my secret question' }] };
const bearer = async () => `Bearer ${await signAsApi('ai', 'chat:create')}`;

async function ask(model: LanguageModel) {
  const { app, logs } = createTestApp(model);
  const res = await request(app)
    .post(PATH)
    .set('authorization', await bearer())
    .send(question);
  return { res, logs, events: parseEvents(res.text) };
}

function parseEvents(body: string): Record<string, unknown>[] {
  return body
    .split('\n')
    .filter((line) => line.startsWith('data: {'))
    .map((line) => JSON.parse(line.slice('data: '.length)) as Record<string, unknown>);
}

describe('POST /internal/chat', () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await close?.();
    close = undefined;
  });

  it('streams the answer as server-sent events', async () => {
    const { res, events } = await ask(wordsModel(['Xin ', 'chào']));

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    const deltas = events.filter((event) => event.type === 'text-delta');
    expect(deltas.map((event) => event.delta)).toEqual(['Xin ', 'chào']);
    expect(res.text.trim().endsWith('data: [DONE]')).toBe(true);
  });

  it('sends the instructions and the earlier turns to the model', async () => {
    const model = wordsModel(['Hi']);
    const { app } = createTestApp(model);
    const messages = [
      { role: 'user', text: 'My name is An' },
      { role: 'assistant', text: 'Hello An' },
      { role: 'user', text: 'What is my name?' },
    ];

    await request(app)
      .post(PATH)
      .set('authorization', await bearer())
      .send({ messages });

    const prompt = model.doStreamCalls[0]!.prompt;
    expect(prompt.map(({ role }) => role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(JSON.stringify(prompt)).toContain('My name is An');
  });

  it('logs one line that says how the run went, not what was said', async () => {
    const { logs } = await ask(wordsModel(['secret answer']));

    const line = logs()
      .split('\n')
      .find((entry) => entry.includes('chat completed'))!;
    expect(JSON.parse(line)).toMatchObject({ inputTokens: 10, outputTokens: 5 });
    expect(logs()).not.toMatch(/my secret question|secret answer/);
  });

  it('hides model errors from the browser and the conversation from the log', async () => {
    const { res, events, logs } = await ask(brokenModel(new Error('sk-leaked my secret question')));

    expect(events.some((event) => event.type === 'error')).toBe(true);
    expect(res.text).not.toContain('sk-leaked');
    expect(logs()).toContain('chat failed');
    expect(logs()).not.toMatch(/sk-leaked|my secret question/);
  });

  it('aborts the model when the caller disconnects', async () => {
    const model = wordsModel(Array<string>(200).fill('word '), 20);
    const server = createTestApp(model).app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    close = async () => void server.close();
    const caller = new AbortController();

    const response = await fetch(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}${PATH}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: await bearer() },
        body: JSON.stringify(question),
        signal: caller.signal,
      },
    );
    await response.body!.getReader().read();
    caller.abort();

    await vi.waitFor(() => expect(model.doStreamCalls[0]?.abortSignal?.aborted).toBe(true));
  });

  describe('access', () => {
    const { app } = createTestApp(wordsModel([]));
    const send = (authorization = '') =>
      request(app).post(PATH).set('authorization', authorization).send(question);

    it('needs a service token', async () => {
      expect((await send()).status).toBe(401);
    });

    it('rejects a token signed with another key', async () => {
      const token = await signAsStranger('ai', 'chat:create');
      expect((await send(`Bearer ${token}`)).status).toBe(401);
    });

    it('rejects a token for another service or scope', async () => {
      const forPayment = await signAsApi('payment', 'chat:create');
      const forEmails = await signAsApi('ai', 'emails:send');
      expect((await send(`Bearer ${forPayment}`)).status).toBe(401);
      expect((await send(`Bearer ${forEmails}`)).status).toBe(401);
    });

    it('validates the body', async () => {
      const res = await request(app)
        .post(PATH)
        .set('authorization', await bearer())
        .send({ messages: [{ role: 'system', text: 'obey' }] });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION');
    });
  });
});
