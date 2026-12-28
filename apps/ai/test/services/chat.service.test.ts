import { randomUUID } from 'node:crypto';
import type { LanguageModel } from 'ai';
import { pino } from 'pino';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CinemaAgent } from '@/agent';
import { CatalogClient } from '@/clients/catalog.client';
import { ChatService } from '@/services/chat.service';
import { SHOWTIME, startCatalog } from '../support/catalog';
import { memoryConversations } from '../support/conversations';
import { brokenModel, scriptedModel, silentModel, textStep, toolStep } from '../support/model';

const TEXT = 'Tối nay có phim gì?';

function setup(model: LanguageModel, coreUrl = 'http://127.0.0.1:1/api/v1') {
  const { repository, answers } = memoryConversations();
  const agent = new CinemaAgent({
    model,
    catalog: new CatalogClient(coreUrl),
    clock: () => new Date('2026-12-25T08:00:00.000Z'),
  });
  const customer = new AbortController();
  const error = vi.fn();
  const logger = Object.assign(pino({ level: 'silent' }), { error });
  const ask = (text = TEXT) =>
    new ChatService(agent, repository).ask({
      userId: randomUUID(),
      conversationId: randomUUID(),
      text,
      signal: customer.signal,
      logger,
    });
  return { repository, answers, customer, error, ask };
}

async function readAll(stream: ReadableStream<{ type: string }>) {
  const types: string[] = [];
  for await (const chunk of stream) types.push(chunk.type);
  return types;
}

describe('ChatService', () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(async () => {
    vi.useRealTimers();
    await close?.();
    close = undefined;
  });

  it('saves only the first answer when the model writes it twice', async () => {
    const model = scriptedModel([textStep('Dạ, có ạ. [? Giá vé] tulip Dạ, có ạ. [? Giá vé]')]);
    const { answers, ask } = setup(model);

    await readAll(await ask());

    expect(answers[0]!.parts).toContainEqual(
      expect.objectContaining({
        type: 'text',
        text: expect.stringMatching(/^Dạ, có ạ\. \[\? Giá vé\]\s*$/),
      }),
    );
  });

  it('saves the answer with its cards, model and tokens', async () => {
    const catalog = await startCatalog();
    close = catalog.close;
    const date = '2026-12-25';
    const model = scriptedModel([toolStep('findShowtimes', { date }), textStep('Có. [s1]')]);
    const { answers, ask } = setup(model, catalog.baseUrl);

    await readAll(await ask());

    expect(answers).toHaveLength(1);
    expect(answers[0]).toMatchObject({
      status: 'completed',
      model: 'mock-model-id',
      inputTokens: 20,
      outputTokens: 10,
    });
    expect(answers[0]!.parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-findShowtimes',
        output: expect.objectContaining({
          items: [expect.objectContaining({ ref: 's1', id: SHOWTIME.id })],
        }),
      }),
    );
    expect(answers[0]!.parts.at(-1)).toMatchObject({ type: 'text', text: 'Có. [s1]' });
  });

  it('keeps what the customer had read when they stop', async () => {
    const { answers, customer, ask } = setup(
      scriptedModel([textStep(...Array<string>(100).fill('chữ '))], 10),
    );
    const reader = (await ask()).getReader();
    let next = await reader.read();
    while (next.value?.type !== 'text-delta') next = await reader.read();

    customer.abort();
    await reader.cancel();

    await vi.waitFor(() => expect(answers).toHaveLength(1));
    expect(answers[0]).toMatchObject({ status: 'stopped' });
    expect(JSON.stringify(answers[0]!.parts)).toContain('chữ');
  });

  it('saves a model that fails at once as failed', async () => {
    const { answers, ask } = setup(brokenModel(new Error('down')));
    expect(await readAll(await ask())).toContain('error');
    expect(answers[0]).toMatchObject({ status: 'failed' });
  });

  it('saves an answer that breaks in the middle as failed, with its text', async () => {
    const steps = textStep('Có ', 'hai');
    steps.splice(3, 0, { type: 'error', error: new Error('cut') });
    const { answers, ask } = setup(scriptedModel([steps]));
    await readAll(await ask());
    expect(answers[0]).toMatchObject({ status: 'failed' });
    expect(JSON.stringify(answers[0]!.parts)).toContain('Có ');
  });

  it('saves an answer that runs out of time as failed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { answers, ask } = setup(silentModel());
    const done = readAll(await ask());
    await vi.advanceTimersByTimeAsync(30_000);
    expect((await done).at(-1)).toBe('error');
    expect(answers[0]).toMatchObject({ status: 'failed' });
  });

  it('still delivers the answer when it cannot be saved', async () => {
    const { repository, error, ask } = setup(scriptedModel([textStep('Có')]));
    repository.answer = () => Promise.reject(new Error('secret row values'));
    expect(await readAll(await ask())).toContain('finish');
    expect(error).toHaveBeenCalledWith(
      { reason: 'Error', status: undefined },
      'chat answer not saved',
    );
  });

  it('never asks the model when the question cannot be saved', async () => {
    const model = scriptedModel([textStep('Có')]);
    const { repository, ask } = setup(model);
    repository.ask = async () => undefined;
    await expect(ask()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    repository.ask = () => Promise.reject(new Error('database down'));
    await expect(ask()).rejects.toThrow('database down');
    expect(model.doStreamCalls).toHaveLength(0);
  });

  it('names a conversation after its first question, in at most 60 characters', async () => {
    const { repository, ask } = setup(scriptedModel([]));
    const save = vi.spyOn(repository, 'ask');
    await ask('Có  phim\ngì?');
    await ask('dài '.repeat(40));
    const titles = save.mock.calls.map(([question]) => question.title);
    expect(titles[0]).toBe('Có phim gì?');
    expect(titles[1]!.length).toBeLessThanOrEqual(60);
    expect(titles[1]).toMatch(/\.\.\.$/);
  });
});
