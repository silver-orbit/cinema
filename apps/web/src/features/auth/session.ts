import type { QueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { getAccessToken, setAccessToken, setUnauthorizedHandler } from '@/api/client';
import { logout, logoutAll, refreshToken } from '@/api/generated/endpoints/auth/auth';
import { getMe } from '@/api/generated/endpoints/me/me';
import type { AccessTokenResponse } from '@/api/generated/model';
import type { Me } from '@/api/generated/model';
import { createRefresher } from '@/features/auth/refresh';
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

type SessionMessage = { type: 'token'; accessToken: string } | { type: 'signed-out' };

let channel: BroadcastChannel | undefined;
let queryClient: QueryClient | undefined;
let initialized = false;

function clearLocal() {
  setAccessToken(undefined);
  queryClient?.clear();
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
    refresh: async () => (await refreshToken()).data.accessToken,
    getToken: getAccessToken,
    setToken: setAccessToken,
    broadcast: (accessToken) => channel?.postMessage({ type: 'token', accessToken }),
    locks: typeof navigator !== 'undefined' ? navigator.locks : undefined,
  });

  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel('cinema-auth');
    channel.onmessage = (event: MessageEvent<SessionMessage>) => {
      const message = event.data;
      if (message?.type === 'token') {
        setAccessToken(message.accessToken);
        // Another tab signed in while this one was logged out.
        if (state.status !== 'authenticated') {
          void getMe()
            .then((res) => setState({ status: 'authenticated', user: res.data }))
            .catch(clearLocal);
        }
      } else if (message?.type === 'signed-out') {
        clearLocal();
      }
    };
  }

  setUnauthorizedHandler(async (failedToken) => {
    try {
      return await refresher(failedToken);
    } catch {
      clearLocal();
      channel?.postMessage({ type: 'signed-out' });
      navigate(loginPath(window.location.pathname + window.location.search));
      return undefined;
    }
  });

  // Bootstrap: turn the refresh cookie into an in-memory token and load /me.
  // Any failure just means "signed out" — public pages stay usable, so no redirect.
  void (async () => {
    try {
      await refresher();
      const res = await getMe();
      setState({ status: 'authenticated', user: res.data });
    } catch {
      clearLocal();
    }
  })();
}

export async function signIn(response: AccessTokenResponse): Promise<SessionUser> {
  setAccessToken(response.data.accessToken);
  try {
    const res = await getMe();
    setState({ status: 'authenticated', user: res.data });
    channel?.postMessage({ type: 'token', accessToken: response.data.accessToken });
    return res.data;
  } catch (error) {
    clearLocal();
    throw error;
  }
}

export async function signOut({ all = false }: { all?: boolean } = {}): Promise<void> {
  try {
    // logoutAll needs the Bearer token, so it must run before clearLocal.
    if (all) await logoutAll();
    else await logout();
  } catch (error) {
    if (all) throw error;
  } finally {
    clearLocal();
    channel?.postMessage({ type: 'signed-out' });
  }
}
