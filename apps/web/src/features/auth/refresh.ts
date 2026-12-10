type RefresherDeps = {
  /** Performs the refresh request and returns the new access token. */
  refresh: () => Promise<string>;
  getToken: () => string | undefined;
  setToken: (token: string) => void;
  /** Notifies other tabs of the new token. */
  broadcast?: (accessToken: string) => void;
  /** Web Locks: makes the refresh single-flight across tabs too. */
  locks?: Pick<LockManager, 'request'>;
};

/**
 * Refresh tokens rotate and a second use of the same cookie revokes the session,
 * so refresh calls are single-flight: callers within a tab share one promise,
 * and `locks` serializes the refresh across tabs (Web Locks API).
 */
export function createRefresher({ refresh, getToken, setToken, broadcast, locks }: RefresherDeps) {
  let inFlight: Promise<string> | undefined;

  const run = async (failedToken?: string): Promise<string> => {
    const current = getToken();
    // Another request/tab already refreshed while we waited for the lock.
    if (current && current !== failedToken) return current;
    const token = await refresh();
    setToken(token);
    broadcast?.(token);
    return token;
  };

  return (failedToken?: string): Promise<string> => {
    inFlight ??= (
      locks ? locks.request('cinema:auth-refresh', () => run(failedToken)) : run(failedToken)
    ).finally(() => {
      inFlight = undefined;
    });
    return inFlight;
  };
}
