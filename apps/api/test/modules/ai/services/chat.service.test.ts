import { ChatService } from '@/modules/ai/services/chat.service';
import { ServiceUnavailableException } from '@repo/backend';
import { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { describe, expect, it, vi } from 'vitest';

const TEXT = 'data: {"type":"text-delta","id":"0","delta":"Có"}\n\n';
const LOOKUP = 'data: {"type":"tool-input-available","toolName":"findMovies"}\n\n';
const ERROR = 'data: {"type":"error","errorText":"An error occurred."}\n\n';
const DONE = 'data: [DONE]\n\n';

const streamOf = (...events: string[]) => Readable.from(events.map((event) => Buffer.from(event)));

async function* breakAfter(event: string) {
  yield Buffer.from(event);
  throw new TypeError('terminated');
}

function setup(open: () => Promise<Readable>) {
  const quota = { take: vi.fn(async () => {}), giveBack: vi.fn(async () => {}) };
  const service = new ChatService({ open, isReady: async () => true }, quota);
  const customer = new AbortController();
  const ask = () =>
    service.ask({
      userId: 'user-1',
      body: { conversationId: 'chat-1', text: 'hi' },
      signal: customer.signal,
      requestId: 'req-1',
    });
  return { quota, customer, ask };
}

describe('ChatService', () => {
  it('passes the answer on unchanged and counts the question', async () => {
    const { quota, ask } = setup(async () => streamOf(LOOKUP, TEXT, DONE));
    expect(await text(await ask())).toBe(LOOKUP + TEXT + DONE);
    expect(quota.take).toHaveBeenCalledExactlyOnceWith('user-1');
    expect(quota.giveBack).not.toHaveBeenCalled();
  });

  it('gives the question back when the model fails before any text', async () => {
    const { quota, ask } = setup(async () => streamOf(LOOKUP, ERROR, DONE));
    expect(await text(await ask())).toBe(LOOKUP + ERROR + DONE);
    expect(quota.giveBack).toHaveBeenCalledExactlyOnceWith('user-1');
  });

  it('counts an answer that breaks after some text', async () => {
    const { quota, ask } = setup(async () => Readable.from(breakAfter(TEXT)));
    await expect(text(await ask())).rejects.toThrow('terminated');
    expect(quota.giveBack).not.toHaveBeenCalled();
  });

  it('gives the question back when the stream breaks before any text', async () => {
    const { quota, ask } = setup(async () => Readable.from(breakAfter(LOOKUP)));
    await expect(text(await ask())).rejects.toThrow('terminated');
    expect(quota.giveBack).toHaveBeenCalledOnce();
  });

  it('gives the question back when the service is down', async () => {
    const { quota, ask } = setup(() => Promise.reject(new ServiceUnavailableException()));
    await expect(ask()).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(quota.giveBack).toHaveBeenCalledOnce();
  });

  it('keeps counting a question that the customer stopped before any text', async () => {
    const { quota, customer, ask } = setup(async () => Readable.from(breakAfter(LOOKUP)));
    const answer = await ask();
    customer.abort();
    await expect(text(answer)).rejects.toThrow();
    expect(quota.giveBack).not.toHaveBeenCalled();
  });

  it('reports the real error when giving back fails too', async () => {
    const { quota, ask } = setup(() => Promise.reject(new ServiceUnavailableException()));
    quota.giveBack.mockRejectedValue(new Error('redis is down'));
    await expect(ask()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('never opens a chat that could not be counted', async () => {
    const open = vi.fn();
    const { quota, ask } = setup(open);
    quota.take.mockRejectedValue(new ServiceUnavailableException());
    await expect(ask()).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(open).not.toHaveBeenCalled();
    expect(quota.giveBack).not.toHaveBeenCalled();
  });
});
