import { CHAT_MAX_MESSAGES, CHAT_MAX_TEXT_LENGTH } from '@repo/contracts';
import type { UIMessage, UIMessageChunk } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setAccessToken } from '@/api/client';
import { chatTransport, toTurns } from '@/features/ai-chat/chat-transport';

const message = (role: UIMessage['role'], ...texts: string[]): UIMessage => ({
  id: crypto.randomUUID(),
  role,
  parts: texts.map((text) => ({ type: 'text', text })),
});

const send = (messages: UIMessage[]) =>
  chatTransport.sendMessages({
    trigger: 'submit-message',
    chatId: 'chat-1',
    messageId: undefined,
    messages,
    abortSignal: undefined,
  });

afterEach(() => {
  setAccessToken(undefined);
  vi.unstubAllGlobals();
});

describe('chatTransport', () => {
  it('sends the question with the access token and reads the answer in parts', async () => {
    setAccessToken('token-1');
    const events = [
      { type: 'text-start', id: '0' },
      { type: 'text-delta', id: '0', delta: 'Có hai ' },
      { type: 'text-delta', id: '0', delta: 'suất. [s1]' },
      { type: 'text-end', id: '0' },
    ];
    const body = [...events.map((event) => JSON.stringify(event)), '[DONE]']
      .map((data) => `data: ${data}\n\n`)
      .join('');
    const fetchMock = vi.fn().mockResolvedValue(new Response(body));
    vi.stubGlobal('fetch', fetchMock);

    const chunks: UIMessageChunk[] = [];
    const reader = (await send([message('user', 'Tối nay có phim gì?')])).getReader();
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      chunks.push(next.value);
    }

    expect(chunks).toEqual(events);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/ai/chat');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer token-1');
    expect(JSON.parse(init.body)).toEqual({
      messages: [{ role: 'user', text: 'Tối nay có phim gì?' }],
    });
  });

  it('reports the question limit with the time to wait', async () => {
    const limited = new Response('{}', { status: 429, headers: { 'Retry-After': '40' } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(limited));
    await expect(send([message('user', 'hi')])).rejects.toMatchObject({
      status: 429,
      retryAfterSeconds: 40,
    });
  });
});

describe('toTurns', () => {
  it('leaves lookup results out', () => {
    const answer = message('assistant', 'Xem phim này [m1]');
    answer.parts.unshift({
      type: 'tool-findMovies',
      toolCallId: '1',
      state: 'output-available',
      input: {},
      output: { items: [{ ref: 'm1' }] },
    });
    expect(toTurns([answer])).toEqual([{ role: 'assistant', text: 'Xem phim này [m1]' }]);
  });

  it('keeps the latest messages', () => {
    const turns = toTurns(Array.from({ length: 14 }, (_, i) => message('user', `q${i}`)));
    expect(turns).toHaveLength(CHAT_MAX_MESSAGES);
    expect(turns.at(-1)?.text).toBe('q13');
  });

  it('skips empty answers and shortens long ones', () => {
    const turns = toTurns([message('assistant'), message('assistant', 'x'.repeat(5000))]);
    expect(turns.map(({ text }) => text.length)).toEqual([CHAT_MAX_TEXT_LENGTH]);
  });
});
