import { describe, expect, it, vi } from 'vitest';
import { createRefresher, type RefreshMessage } from '@/features/auth/refresh';

type LockCb = (lock: { mode: 'exclusive' } | null) => Promise<string>;

/**
 * Promise-chain mutex standing in for navigator.locks, with support for the
 * `{ ifAvailable: true }` fast path (callback receives null while held).
 */
function fakeLocks() {
  let held = false;
  const queue: (() => void)[] = [];
  const request = (name: string, optsOrCb: unknown, maybeCb?: LockCb): Promise<string> => {
    const ifAvailable = typeof optsOrCb === 'object' && optsOrCb !== null;
    const cb = (typeof optsOrCb === 'function' ? optsOrCb : maybeCb) as LockCb;
    if (ifAvailable && held) return cb(null);
    return new Promise<string>((resolve, reject) => {
      const attempt = () => {
        if (held) {
          queue.push(attempt);
          return;
        }
        held = true;
        cb({ mode: 'exclusive' })
          .then(resolve, reject)
          .finally(() => {
            held = false;
            queue.shift()?.();
          });
      };
      attempt();
    });
  };
  return { request } as Pick<LockManager, 'request'>;
}

/** Hub delivering each tab's broadcasts to the other tab after a delay — like a real BroadcastChannel. */
function fakeChannel(delayMs = 20) {
  const receivers: ((message: RefreshMessage) => void)[] = [];
  const broadcastFor = (index: number) => (message: RefreshMessage) => {
    receivers.forEach((receive, i) => {
      if (i !== index) setTimeout(() => receive(message), delayMs);
    });
  };
  return {
    register: (receive: (message: RefreshMessage) => void) => receivers.push(receive) - 1,
    broadcastFor,
  };
}

describe('createRefresher', () => {
  it('shares one in-flight refresh between concurrent callers in a tab', async () => {
    let token: string | undefined = 'old';
    const refresh = vi
      .fn()
      .mockImplementation(() => new Promise<string>((r) => setTimeout(() => r('new'), 5)));
    const refresher = createRefresher({
      refresh,
      getToken: () => token,
      setToken: (t) => {
        token = t;
      },
    });

    const results = await Promise.all([
      refresher.refresh('old'),
      refresher.refresh('old'),
      refresher.refresh('old'),
    ]);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(results).toEqual(['new', 'new', 'new']);
    expect(token).toBe('new');
  });

  it('does not refresh again when the lock is released before the result broadcast arrives', async () => {
    const locks = fakeLocks();
    const channel = fakeChannel(20);
    const refresh = vi
      .fn()
      .mockImplementation(() => new Promise<string>((r) => setTimeout(() => r('new'), 10)));

    let tabA: string | undefined = 'old';
    let tabB: string | undefined = 'old';
    const makeTab = (get: () => string | undefined, set: (t: string) => void, index: number) => {
      const refresher = createRefresher({
        refresh,
        getToken: get,
        setToken: set,
        broadcast: channel.broadcastFor(index),
        locks,
        peerTimeoutMs: 200,
      });
      channel.register(refresher.receive);
      return refresher;
    };
    const refresherA = makeTab(
      () => tabA,
      (t) => {
        tabA = t;
      },
      0,
    );
    const refresherB = makeTab(
      () => tabB,
      (t) => {
        tabB = t;
      },
      1,
    );

    const [a, b] = await Promise.all([refresherA.refresh('old'), refresherB.refresh('old')]);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect([a, b]).toEqual(['new', 'new']);
  });

  it('refreshes itself when the peer refresh it waited for fails', async () => {
    const locks = fakeLocks();
    const channel = fakeChannel(5);
    const refresh = vi.fn().mockRejectedValueOnce(new Error('revoked')).mockResolvedValue('new');

    let tabA: string | undefined = 'old';
    let tabB: string | undefined = 'old';
    const refresherA = createRefresher({
      refresh,
      getToken: () => tabA,
      setToken: (t) => {
        tabA = t;
      },
      broadcast: channel.broadcastFor(0),
      locks,
      peerTimeoutMs: 200,
    });
    const refresherB = createRefresher({
      refresh,
      getToken: () => tabB,
      setToken: (t) => {
        tabB = t;
      },
      broadcast: channel.broadcastFor(1),
      locks,
      peerTimeoutMs: 200,
    });
    channel.register(refresherA.receive);
    channel.register(refresherB.receive);

    const [a, b] = await Promise.allSettled([refresherA.refresh('old'), refresherB.refresh('old')]);

    expect(refresh).toHaveBeenCalledTimes(2);
    expect(a.status).toBe('rejected');
    expect(b).toMatchObject({ status: 'fulfilled', value: 'new' });
    expect(tabB).toBe('new');
  });

  it('refreshes itself when the peer never reports a result', async () => {
    vi.useFakeTimers();
    try {
      let token: string | undefined = 'old';
      const refresh = vi.fn().mockResolvedValue('new');
      const refresher = createRefresher({
        refresh,
        getToken: () => token,
        setToken: (t) => {
          token = t;
        },
        peerTimeoutMs: 50,
      });
      // A peer announced a refresh and then vanished (crashed tab, lost message).
      refresher.receive({ type: 'refresh-started' });

      const pending = refresher.refresh('old');
      await vi.advanceTimersByTimeAsync(60);

      await expect(pending).resolves.toBe('new');
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(token).toBe('new');
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not refresh when the stored token already differs from the failed one', async () => {
    const token = 'already-fresh';
    const refresh = vi.fn();
    const refresher = createRefresher({
      refresh,
      getToken: () => token,
      setToken: vi.fn(),
    });

    await expect(refresher.refresh('stale')).resolves.toBe('already-fresh');
    expect(refresh).not.toHaveBeenCalled();
  });
});
