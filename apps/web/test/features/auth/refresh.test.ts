import { describe, expect, it, vi } from 'vitest';
import { createRefresher } from '@/features/auth/refresh';

describe('createRefresher', () => {
  it('shares one in-flight refresh between concurrent callers', async () => {
    let token: string | undefined = 'old';
    const refresh = vi
      .fn()
      .mockImplementation(
        () => new Promise<string>((resolve) => setTimeout(() => resolve('new'), 5)),
      );
    const refresher = createRefresher({
      refresh,
      getToken: () => token,
      setToken: (t) => {
        token = t;
      },
    });

    const results = await Promise.all([refresher('old'), refresher('old'), refresher('old')]);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(results).toEqual(['new', 'new', 'new']);
    expect(token).toBe('new');
  });

  it('serializes refresh across tabs through Web Locks', async () => {
    // A promise-chain mutex standing in for navigator.locks.
    let queue: Promise<unknown> = Promise.resolve();
    const locks: Pick<LockManager, 'request'> = {
      request: (_name, callback) => {
        const result = queue.then(() => (callback as () => Promise<string>)());
        queue = result.catch(() => {});
        return result;
      },
    };

    const refresh = vi
      .fn()
      .mockImplementation(
        () => new Promise<string>((resolve) => setTimeout(() => resolve('new'), 5)),
      );

    // Two "tabs": separate token stores, same lock manager, and each tab's
    // broadcast writes the new token into the other tab's store.
    let tabA: string | undefined = 'old';
    let tabB: string | undefined = 'old';
    const refresherA = createRefresher({
      refresh,
      getToken: () => tabA,
      setToken: (t) => {
        tabA = t;
      },
      broadcast: (t) => {
        tabB = t;
      },
      locks,
    });
    const refresherB = createRefresher({
      refresh,
      getToken: () => tabB,
      setToken: (t) => {
        tabB = t;
      },
      broadcast: (t) => {
        tabA = t;
      },
      locks,
    });

    const [a, b] = await Promise.all([refresherA('old'), refresherB('old')]);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect([a, b]).toEqual(['new', 'new']);
    expect([tabA, tabB]).toEqual(['new', 'new']);
  });

  it('does not refresh when the stored token already differs from the failed one', async () => {
    const token = 'already-fresh';
    const refresh = vi.fn();
    const refresher = createRefresher({
      refresh,
      getToken: () => token,
      setToken: vi.fn(),
    });

    await expect(refresher('stale')).resolves.toBe('already-fresh');
    expect(refresh).not.toHaveBeenCalled();
  });
});
