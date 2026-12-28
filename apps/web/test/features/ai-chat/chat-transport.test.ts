import type { UIMessageChunk } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setAccessToken } from '@/api/client';
import type { ChatUiMessage } from '@/features/ai-chat/chat.types';
import { chatTransport } from '@/features/ai-chat/chat-transport';

const message = (role: ChatUiMessage['role'], ...texts: string[]): ChatUiMessage => ({
  id: crypto.randomUUID(),
  role,
  parts: texts.map((text) => ({ type: 'text', text })),
});

const send = (messages: ChatUiMessage[]) =>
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
  it('sends the new question only, with the access token and reads the answer in parts', async () => {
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
    const messages = [
      message('user', 'Câu cũ'),
      message('assistant', 'Trả lời cũ'),
      message('user', 'Tối nay có phim gì?'),
    ];
    const fetchMock = vi.fn().mockResolvedValue(new Response(body));
    vi.stubGlobal('fetch', fetchMock);

    const chunks: UIMessageChunk[] = [];
    const reader = (await send(messages)).getReader();
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      chunks.push(next.value);
    }

    expect(chunks).toEqual(events);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/ai/chat');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer token-1');
    expect(JSON.parse(init.body)).toEqual({
      conversationId: 'chat-1',
      text: 'Tối nay có phim gì?',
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
