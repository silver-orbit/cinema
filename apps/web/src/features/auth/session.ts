import type { QueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { ApiError, getAccessToken, setAccessToken, setUnauthorizedHandler } from '@/api/client';
import { logout, logoutAll, refreshToken } from '@/api/generated/endpoints/auth/auth';
import { getMe } from '@/api/generated/endpoints/me/me';
import type { AccessTokenResponse } from '@/api/generated/model';
import type { Me } from '@/api/generated/model';
import { createRefresher, type RefreshMessage } from '@/features/auth/refresh';
import { loginPath } from '@/features/auth/return-to';

export type SessionStatus = 'loading' | 'authenticated' | 'unauthenticated';

export type SessionUser = Me;

type SessionState = { status: SessionStatus; user: SessionUser | null };

let state: SessionState = { status: 'loading', user: null };
const listeners = new Set<() => void>();

function setState(next: SessionState) {
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSession(): { user: SessionUser | null; status: SessionStatus } {
  return useSyncExternalStore(subscribe, () => state);
}

/** Updates the in-memory session user after a profile change so headers stay in sync. */
export function updateSessionUser(user: SessionUser): void {
  if (state.status !== 'authenticated' || state.user?.id !== user.id) return;
  setState({ status: 'authenticated', user });
}

type SessionMessage =
  RefreshMessage | { type: 'signed-in'; accessToken: string } | { type: 'signed-out' };

/** A refresh that finished after the session changed must not write its token. */
class StaleSessionError extends Error {
  constructor() {
    super('Session changed while refreshing');
    this.name = 'StaleSessionError';
  }
}

let channel: BroadcastChannel | undefined;
let queryClient: QueryClient | undefined;
let initialized = false;
let version = 0;

function clearLocal() {
  const wasSignedIn = state.status === 'authenticated';
  version += 1;
  setAccessToken(undefined);
  // Public catalog queries are shared across sessions. Removing them while a
  // page is mounted cancels its requests and can leave its observers loading.
  queryClient?.removeQueries({
    // A guest lookup has its own cookie, so learning that nobody is signed in must not drop it.
    predicate: ({ queryKey: [path] }) =>
      typeof path !== 'string' ||
      !(path.startsWith('/catalog/') || (!wasSignedIn && path.startsWith('/orders/lookup/'))),
  });
  queryClient?.getMutationCache().clear();
  setState({ status: 'unauthenticated', user: null });
}

type InitOptions = {
  /** Used to send the user to /login when their session is revoked mid-request. */
  navigate: (to: string) => void;
  queryClient?: QueryClient;
};

export function initSession({ navigate, queryClient: client }: InitOptions) {
  if (initialized) return;
  initialized = true;
  queryClient = client;

  const refresher = createRefresher({
    refresh: async () => {
      const v = version;
      const token = (await refreshToken()).data.accessToken;
      if (v !== version) throw new StaleSessionError();
      return token;
    },
    getToken: getAccessToken,
    setToken: setAccessToken,
    broadcast: (message) => channel?.postMessage(message),
    locks: typeof navigator !== 'undefined' ? navigator.locks : undefined,
  });

  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel('cinema-auth');
    channel.onmessage = (event: MessageEvent<SessionMessage>) => {
      const message = event.data;
      if (
        message?.type === 'refresh-started' ||
        message?.type === 'refreshed' ||
        message?.type === 'refresh-failed'
      ) {
        // A signed-out tab must not adopt a peer's token, but still settles the peer state.
        const signedOut = message.type === 'refreshed' && state.status === 'unauthenticated';
        refresher.receive(signedOut ? { type: 'refresh-failed' } : message);
      } else if (message?.type === 'signed-in') {
        const v = ++version;
        setAccessToken(message.accessToken);
        void getMe()
          .then((res) => {
            if (v === version) setState({ status: 'authenticated', user: res.data });
          })
          .catch(() => {
            if (v === version) clearLocal();
          });
      } else if (message?.type === 'signed-out') {
        clearLocal();
      }
    };
  }

  setUnauthorizedHandler(() => {
    // Captured at send time: a 401 answered under a different session must not retry.
    const v = version;
    return async (failedToken) => {
      if (v !== version) return undefined;
      try {
        const token = await refresher.refresh(failedToken);
        return v === version ? token : undefined;
      } catch (error) {
        // The session already moved on (signed out / new sign-in): don't touch it.
        if (v !== version || error instanceof StaleSessionError) return undefined;
        clearLocal();
        channel?.postMessage({ type: 'signed-out' });
        navigate(loginPath(window.location.pathname + window.location.search));
        return undefined;
      }
    };
  });

  // Bootstrap: turn the refresh cookie into an in-memory token and load /me.
  // Any failure just means "signed out". Public pages stay usable, so no redirect.
  const v = version;
  void (async () => {
    try {
      await refresher.refresh();
      const res = await getMe();
      if (v === version) setState({ status: 'authenticated', user: res.data });
    } catch {
      if (v === version) clearLocal();
    }
  })();
}

export async function signIn(response: AccessTokenResponse): Promise<SessionUser> {
  const v = ++version;
  setAccessToken(response.data.accessToken);
  try {
    const res = await getMe();
    if (v === version) {
      setState({ status: 'authenticated', user: res.data });
      channel?.postMessage({ type: 'signed-in', accessToken: response.data.accessToken });
    }
    return res.data;
  } catch (error) {
    if (v === version) clearLocal();
    throw error;
  }
}

export async function signOut({ all = false }: { all?: boolean } = {}): Promise<void> {
  try {
    // logoutAll needs the Bearer token, so it must run before clearLocal.
    if (all) await logoutAll();
    else await logout();
  } catch (error) {
    // 401 means the session is already gone on the server: clear locally.
    if (error instanceof ApiError && error.status === 401) {
      clearLocal();
      channel?.postMessage({ type: 'signed-out' });
      return;
    }
    // Real failure (e.g. network): keep the local session and report it.
    throw error;
  }
  clearLocal();
  channel?.postMessage({ type: 'signed-out' });
}
