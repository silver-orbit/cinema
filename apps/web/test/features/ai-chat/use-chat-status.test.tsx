import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useChatStatus } from '@/features/ai-chat/use-chat-status';
import { createTestQueryClient } from '../../render';

const answer = (ready: boolean) => Response.json({ success: true, data: { ready } });

function setup(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock);
  const client = createTestQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useChatStatus(), { wrapper }).result;
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('useChatStatus', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks again until the assistant is awake, then stops', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(answer(false))
      .mockResolvedValueOnce(answer(false))
      .mockImplementation(async () => answer(true));
    const status = setup(fetchMock);

    await pass(0);
    expect(status.current).toEqual({ ready: false, waking: true });
    await pass(2900);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await pass(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await pass(3100);
    expect(status.current).toEqual({ ready: true, waking: false });

    await pass(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not keep asking after an error', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response('{}', { status: 401 }));
    const status = setup(fetchMock);
    await pass(0);
    expect(status.current).toEqual({ ready: false, waking: false });
    await pass(30_000);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
