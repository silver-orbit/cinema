import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ConversationsRepository } from '@/model';
import { createTestApp, signAsApi } from '../support/app';
import { useTestDb } from '../support/database';
import { scriptedModel, textStep } from '../support/model';

const PATH = '/api/v1/internal/conversations';

describe('saved conversations', () => {
  const ctx = useTestDb();

  function setup(...answers: string[]) {
    const model = scriptedModel(answers.map((text) => textStep(text)));
    const { app } = createTestApp(model, undefined, new ConversationsRepository(ctx.db));
    const userId = randomUUID();
    const ask = async (text: string, conversationId: string = randomUUID(), owner = userId) =>
      request(app)
        .post('/api/v1/internal/chat')
        .set('authorization', `Bearer ${await signAsApi('ai', 'chat:create')}`)
        .send({ userId: owner, conversationId, text });
    const call = async (method: 'get' | 'patch' | 'delete', path = '', owner = userId, body = {}) =>
      request(app)
        [method](PATH + path)
        .query({ userId: owner, page: 1, limit: 20 })
        .set('authorization', `Bearer ${await signAsApi('ai', 'conversations:manage')}`)
        .send(method === 'patch' ? body : undefined);
    return { app, model, userId, ask, call };
  }

  it('continues a conversation from what was saved', async () => {
    const { model, ask, call } = setup('Chào An', 'Bạn tên An');
    const id = randomUUID();
    await ask('Mình tên An', id);
    await ask('Mình tên gì?', id);

    expect(JSON.stringify(model.doStreamCalls[1]!.prompt)).toMatch(
      /Mình tên An.*Chào An.*Mình tên gì/,
    );
    const { data } = (await call('get', `/${id}`)).body;
    expect(data).toMatchObject({ id, title: 'Mình tên An' });
    expect(
      data.messages.map((m: { role: string; parts: { text?: string }[]; status: string }) => [
        m.role,
        m.parts.at(-1)!.text,
        m.status,
      ]),
    ).toEqual([
      ['user', 'Mình tên An', 'completed'],
      ['assistant', 'Chào An', 'completed'],
      ['user', 'Mình tên gì?', 'completed'],
      ['assistant', 'Bạn tên An', 'completed'],
    ]);
  });

  it('gives the browser and the database the same message id', async () => {
    const { ask, call } = setup('Chào');
    const id = randomUUID();
    const res = await ask('hi', id);
    const [, answer] = (await call('get', `/${id}`)).body.data.messages;
    expect(res.text).toContain(`"messageId":"${answer.id}"`);
  });

  it('shows the model the latest ten messages only', async () => {
    const { model, ask } = setup(...Array<string>(7).fill('ok'));
    const id = randomUUID();
    for (let i = 0; i < 7; i++) await ask(`q${i}`, id);
    const prompt = model.doStreamCalls.at(-1)!.prompt.filter(({ role }) => role !== 'system');
    expect(prompt).toHaveLength(10);
    expect(JSON.stringify(prompt.at(-1))).toContain('q6');
  });

  it('lists only my conversations, the latest question first', async () => {
    const { ask, call } = setup();
    const [first, second] = [randomUUID(), randomUUID()];
    await ask('first', first);
    await ask('second', second);
    await ask('again', first);
    await ask('not mine', randomUUID(), randomUUID());

    const { data } = (await call('get')).body;
    expect(data).toMatchObject({ page: 1, limit: 20, total: 2 });
    expect(data.items.map((c: { id: string; title: string }) => [c.id, c.title])).toEqual([
      [first, 'first'],
      [second, 'second'],
    ]);
  });

  it('renames without moving the conversation to the top', async () => {
    const { ask, call, userId } = setup();
    const id = randomUUID();
    await ask('old', id);
    await ask('newer');
    const res = await call('patch', `/${id}`, userId, { title: '  Cuối tuần  ' });
    expect(res.body.data.title).toBe('Cuối tuần');
    const { items } = (await call('get')).body.data;
    expect(items.map((c: { title: string }) => c.title)).toEqual(['newer', 'Cuối tuần']);
  });

  it('deletes a conversation with its messages', async () => {
    const { ask, call } = setup();
    const [id, kept] = [randomUUID(), randomUUID()];
    await ask('hi', id);
    await ask('hi', kept);
    expect((await call('delete', `/${id}`)).status).toBe(200);
    expect((await call('get', `/${id}`)).status).toBe(404);
    expect(await ctx.db('messages').where({ conversation_id: id })).toEqual([]);
    expect(await ctx.db('messages').where({ conversation_id: kept })).toHaveLength(2);
  });

  it('answers 404 for the conversation of someone else and changes nothing', async () => {
    const { model, ask, call } = setup();
    const [id, stranger] = [randomUUID(), randomUUID()];
    await ask('hi', id);

    const attempts = [
      await ask('let me in', id, stranger),
      await call('get', `/${id}`, stranger),
      await call('patch', `/${id}`, stranger, { title: 'x' }),
      await call('delete', `/${id}`, stranger),
      await call('get', `/${randomUUID()}`),
    ];

    expect(attempts.map(({ status }) => status)).toEqual([404, 404, 404, 404, 404]);
    expect(model.doStreamCalls).toHaveLength(1);
    const { data } = (await call('get', `/${id}`)).body;
    expect(data.title).toBe('hi');
    expect(data.messages).toHaveLength(2);
  });

  it('keeps both questions when two arrive at once', async () => {
    const { ask, call } = setup('a', 'b');
    const id = randomUUID();
    await Promise.all([ask('one', id), ask('two', id)]);
    expect((await call('get', `/${id}`)).body.data.messages).toHaveLength(4);
  });

  it('needs its own scope', async () => {
    const { app } = setup();
    const res = await request(app)
      .get(PATH)
      .set('authorization', `Bearer ${await signAsApi('ai', 'chat:create')}`);
    expect(res.status).toBe(401);
  });

  it.each(['', '   ', 'x'.repeat(101), 'a\0b'])('rejects the title %j', async (title) => {
    const { call, userId } = setup();
    expect((await call('patch', `/${randomUUID()}`, userId, { title })).status).toBe(400);
  });
});
