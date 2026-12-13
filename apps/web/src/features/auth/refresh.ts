export type RefreshMessage =
  | { type: 'refresh-started' }
  | { type: 'refreshed'; accessToken: string }
  | { type: 'refresh-failed' };

type RefresherDeps = {
  /** Performs the refresh request and returns the new access token. */
  refresh: () => Promise<string>;
  getToken: () => string | undefined;
  setToken: (token: string) => void;
  /** Notifies other tabs of refresh progress. */
  broadcast?: (message: RefreshMessage) => void;
  /** Web Locks: makes the refresh single-flight across tabs too. */
  locks?: Pick<LockManager, 'request'>;
  /** How long to wait for another tab's refresh result before refreshing ourselves. */
  peerTimeoutMs?: number;
};

const LOCK_NAME = 'cinema:auth-refresh';
const DEFAULT_PEER_TIMEOUT_MS = 5000;

/**
 * Refresh tokens rotate and a second use of the same cookie revokes the session,
 * so refresh calls are single-flight: callers within a tab share one promise and
 * `locks` serializes the network call across tabs.
 *
 * A tab that wins the lock right after a peer released it may not have received
 * the peer's `refreshed` broadcast yet, so progress is also broadcast:
 * `refresh-started` goes out before the network call, and a contended lock
 * acquirer with no peer result yet waits for one (bounded by `peerTimeoutMs`)
 * instead of refreshing again. Messages on one BroadcastChannel keep order, so
 * either the token is already here or a peer is mid-refresh.
 */
export function createRefresher({
  refresh,
  getToken,
  setToken,
  broadcast,
  locks,
  peerTimeoutMs = DEFAULT_PEER_TIMEOUT_MS,
}: RefresherDeps) {
  let inFlight: Promise<string> | undefined;
  let peerRefreshing = false;
  let resultSeq = 0;
  const waiters = new Set<(token: string | undefined) => void>();

  function receive(message: RefreshMessage) {
    if (message.type === 'refresh-started') {
      peerRefreshing = true;
      return;
    }
    peerRefreshing = false;
    resultSeq += 1;
    const token = message.type === 'refreshed' ? message.accessToken : undefined;
    if (token !== undefined) setToken(token);
    waiters.forEach((resolve) => resolve(token));
    waiters.clear();
  }

  function waitForPeer(): Promise<string | undefined> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        waiters.delete(onResult);
        resolve(undefined);
      }, peerTimeoutMs);
      const onResult = (token: string | undefined) => {
        clearTimeout(timer);
        resolve(token);
      };
      waiters.add(onResult);
    });
  }

  async function run(
    failedToken: string | undefined,
    contended: boolean,
    seqAtRequest: number,
  ): Promise<string> {
    const freshToken = () => {
      const current = getToken();
      return current && current !== failedToken ? current : undefined;
    };
    const existing = freshToken();
    if (existing !== undefined) return existing;

    // Either a peer told us it is refreshing, or the lock was held when we asked
    // and no result has reached us yet: wait for that peer's outcome first.
    if (peerRefreshing || (contended && resultSeq === seqAtRequest)) {
      const peerToken = await waitForPeer();
      if (peerToken !== undefined) return peerToken;
      const existing = freshToken();
      if (existing !== undefined) return existing;
    }

    broadcast?.({ type: 'refresh-started' });
    try {
      const token = await refresh();
      setToken(token);
      broadcast?.({ type: 'refreshed', accessToken: token });
      return token;
    } catch (error) {
      broadcast?.({ type: 'refresh-failed' });
      throw error;
    }
  }

  function requestRefresh(failedToken?: string): Promise<string> {
    const seqAtRequest = resultSeq;
    if (!locks) return run(failedToken, false, seqAtRequest);

    return locks.request(LOCK_NAME, { ifAvailable: true }, (lock) => {
      if (lock === null) {
        // Another tab is refreshing: queue for the lock, then decide.
        return locks.request(LOCK_NAME, () => run(failedToken, true, seqAtRequest));
      }
      return run(failedToken, false, seqAtRequest);
    });
  }

  return {
    refresh(failedToken?: string): Promise<string> {
      inFlight ??= requestRefresh(failedToken).finally(() => {
        inFlight = undefined;
      });
      return inFlight;
    },
    receive,
  };
}
