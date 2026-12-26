import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { LanguageModel } from 'ai';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createModel } from '@/agent';
import type { Env } from '@/config';
import { createTestApp, signAsApi, signAsStranger } from '../support/app';
import { MOVIE, startCatalog } from '../support/catalog';
import { brokenModel, scriptedModel, silentModel, textStep, toolStep } from '../support/model';

const PATH = '/api/v1/internal/chat';
const question = {
  userId: randomUUID(),
  conversationId: randomUUID(),
  text: 'my secret question',
};
const bearer = async () => `Bearer ${await signAsApi('ai', 'chat:create')}`;

async function ask(model: LanguageModel, coreUrl?: string) {
  const { app, logs } = createTestApp(model, coreUrl);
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

/** `vi.waitFor` moves fake timers forward, so this waits on real turns of the event loop. */
async function until(ready: () => boolean): Promise<void> {
  while (!ready()) await new Promise((resolve) => setImmediate(resolve));
}

describe('POST /internal/chat', () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await close?.();
    close = undefined;
  });

  it('streams the answer as server-sent events', async () => {
    const { res, events } = await ask(scriptedModel([textStep('Xin ', 'chào')]));

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    const deltas = events.filter((event) => event.type === 'text-delta');
    expect(deltas.map((event) => event.delta)).toEqual(['Xin ', 'chào']);
    expect(res.text.trim().endsWith('data: [DONE]')).toBe(true);
  });

  it('sends the instructions and the earlier messages to the model', async () => {
    const model = scriptedModel([textStep('Hello An'), textStep('An')]);
    const { app } = createTestApp(model);
    for (const text of ['My name is An', 'What is my name?']) {
      await request(app)
        .post(PATH)
        .set('authorization', await bearer())
        .send({ ...question, text });
    }

    const prompt = model.doStreamCalls[1]!.prompt;
    expect(prompt.map(({ role }) => role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(JSON.stringify(prompt)).toMatch(/My name is An.*Hello An.*What is my name/);
  });

  it('runs a tool, sends its result to the browser and back to the model', async () => {
    const catalog = await startCatalog();
    close = catalog.close;
    const model = scriptedModel([toolStep('findMovies', { title: 'Incep' }), textStep('Có [m1]')]);

    const { events } = await ask(model, catalog.baseUrl);

    expect(catalog.urls).toEqual(['/api/v1/catalog/movies?limit=100']);
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'tool-output-available',
        output: expect.objectContaining({ items: [{ ref: 'm1', ...MOVIE }] }),
      }),
    );
    expect(JSON.stringify(model.doStreamCalls[1]?.prompt)).toContain('A thief enters dreams.');
  });

  it('keeps answering when a tool fails', async () => {
    const catalog = await startCatalog({}, 500);
    close = catalog.close;
    const model = scriptedModel([toolStep('findCinemas', {}), textStep('Chưa tra được')]);

    const { events, logs } = await ask(model, catalog.baseUrl);

    expect(logs()).toContain(
      '"toolErrors":[{"tool":"findCinemas","reason":"ServiceUnavailableException"}]',
    );
    expect(events.some((event) => event.type === 'tool-output-error')).toBe(true);
    expect(events.some((event) => event.delta === 'Chưa tra được')).toBe(true);
  });

  it('stops after five steps and asks for an answer in the last one', async () => {
    const catalog = await startCatalog();
    close = catalog.close;
    const model = scriptedModel(Array(9).fill(toolStep('findCinemas', {})));

    await ask(model, catalog.baseUrl);

    const choices = model.doStreamCalls.map(({ toolChoice }) => toolChoice?.type);
    expect(choices).toEqual(['auto', 'auto', 'auto', 'auto', 'none']);
  });

  it('logs one line that says how the run went, not what was said', async () => {
    const catalog = await startCatalog();
    close = catalog.close;
    const model = scriptedModel([toolStep('findMovies', {}), textStep('Có Inception')]);

    const { logs } = await ask(model, catalog.baseUrl);

    const line = logs()
      .split('\n')
      .find((entry) => entry.includes('chat completed'))!;
    expect(JSON.parse(line)).toMatchObject({
      steps: 2,
      tools: ['findMovies'],
      inputTokens: 20,
      outputTokens: 10,
    });
    expect(logs()).not.toMatch(/my secret question|Có Inception/);
  });

  it('hides model errors from the browser and the conversation from the log', async () => {
    const { res, events, logs } = await ask(brokenModel(new Error('sk-leaked my secret question')));

    expect(events.some((event) => event.type === 'error')).toBe(true);
    expect(res.text).not.toContain('sk-leaked');
    expect(logs()).toContain('chat failed');
    expect(logs()).not.toMatch(/sk-leaked|my secret question/);
  });

  it('aborts the model when the caller disconnects', async () => {
    const model = scriptedModel([textStep(...Array<string>(200).fill('word '))], 20);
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

  describe('time limit', () => {
    beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
    afterEach(() => void vi.useRealTimers());

    it('tells the customer when the model opens an answer but stays silent', async () => {
      const model = silentModel();
      const answer = ask(model);
      await until(() => model.doStreamCalls.length > 0);
      await vi.advanceTimersByTimeAsync(10_000);

      const { events, logs } = await answer;
      expect(events.at(-1)).toEqual({ type: 'error', errorText: 'The answer took too long.' });
      expect(logs()).toContain('chat timed out');
    });

    it('gives up on a provider that never responds', async () => {
      const provider = createServer();
      let asked = false;
      provider.on('request', () => (asked = true));
      await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
      close = async () => void provider.closeAllConnections();
      const { port } = provider.address() as AddressInfo;

      const answer = ask(
        createModel({
          OPENAI_API_KEY: 'test',
          OPENAI_BASE_URL: `http://127.0.0.1:${port}/v1`,
          AI_MODEL: 'test',
        } as Env),
      );
      await until(() => asked);
      await vi.advanceTimersByTimeAsync(10_000);

      const { events, logs } = await answer;
      expect(events.at(-1)?.type).toBe('error');
      expect(logs()).toContain('"reason":"TimeoutError"');
    });
  });

  describe('access', () => {
    const { app } = createTestApp(scriptedModel([]));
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
        .send({ ...question, text: ' ' });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION');
    });
  });
});
