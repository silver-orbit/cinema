import { QueryClient } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/client';
import { logout, logoutAll, refreshToken } from '@/api/generated/endpoints/auth/auth';
import { getMe } from '@/api/generated/endpoints/me/me';
import type { Me } from '@/api/generated/model';

vi.mock('@/api/generated/endpoints/auth/auth', () => ({
  login: vi.fn(),
  signInWithGoogle: vi.fn(),
  refreshToken: vi.fn(),
  logout: vi.fn(),
  logoutAll: vi.fn(),
}));

vi.mock('@/api/generated/endpoints/me/me', () => ({
  getMe: vi.fn(),
  useGetMe: vi.fn(),
  getGetMeQueryKey: vi.fn(),
  getGetMeQueryOptions: vi.fn(),
}));

const refreshTokenMock = vi.mocked(refreshToken);
const getMeMock = vi.mocked(getMe);
const logoutMock = vi.mocked(logout);
const logoutAllMock = vi.mocked(logoutAll);

const me: Me = {
  id: 'u1',
  email: 'ada@example.com',
  fullName: 'Ada Lovelace',
  phone: null,
  dateOfBirth: null,
  role: 'customer',
  cinemaId: null,
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00Z',
};

const meResponse = (user: Me = me) => ({
  success: true as const,
  data: user,
  message: 'ok',
  timestamp: '2026-01-01T00:00:00Z',
});

const tokenResponse = (accessToken: string) => ({
  success: true as const,
  data: { accessToken, tokenType: 'Bearer' as const, expiresIn: 900 },
  message: 'ok',
  timestamp: '2026-01-01T00:00:00Z',
});

type SessionModule = typeof import('@/features/auth/session');
type ClientModule = typeof import('@/api/client');

/** Inert BroadcastChannel: posts are recorded, incoming messages are delivered by the test. */
class FakeBroadcastChannel {
  static instances: FakeBroadcastChannel[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  readonly posted: unknown[] = [];
  constructor(public readonly name: string) {
    FakeBroadcastChannel.instances.push(this);
  }
  postMessage(message: unknown) {
    this.posted.push(message);
  }
  close() {}
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function loadModules(): Promise<{
  session: SessionModule;
  client: ClientModule;
  channel: () => FakeBroadcastChannel;
}> {
  vi.resetModules();
  FakeBroadcastChannel.instances = [];
  vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel);
  const [session, client] = await Promise.all([
    import('@/features/auth/session'),
    import('@/api/client'),
  ]);
  return {
    session,
    client,
    channel: () => {
      const instance = FakeBroadcastChannel.instances[0];
      if (!instance) throw new Error('initSession did not create a channel');
      return instance;
    },
  };
}

function fromPeer(channel: FakeBroadcastChannel, message: unknown) {
  channel.onmessage?.(new MessageEvent('message', { data: message }));
}

function observeSession(session: SessionModule) {
  let observed: { user: Me | null; status: string } = { user: null, status: 'loading' };
  function Probe() {
    observed = session.useSession();
    return null;
  }
  render(<Probe />);
  return () => observed;
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

describe('public catalog during session changes', () => {
  it.each(['guest bootstrap', 'logout then login'])(
    'keeps an in-flight catalog request during %s',
    async (scenario) => {
      const { session } = await loadModules();
      const queryClient = new QueryClient();
      const get = observeSession(session);
      const refresh = deferred<ReturnType<typeof tokenResponse>>();
      refreshTokenMock.mockReturnValueOnce(refresh.promise);
      session.initSession({ navigate: vi.fn(), queryClient });
      if (scenario === 'logout then login') {
        getMeMock.mockResolvedValueOnce(meResponse());
        refresh.resolve(tokenResponse('first'));
        await waitFor(() => expect(get().status).toBe('authenticated'));
        queryClient.setQueryData(['/me'], me);
        queryClient.setQueryData(['/admin/users'], [me]);
      }

      const catalog = deferred<string[]>();
      const key = ['/catalog/movies', { isFeatured: true }];
      const result = queryClient.fetchQuery({ queryKey: key, queryFn: () => catalog.promise });
      const completion = Promise.allSettled([result]);
      if (scenario === 'guest bootstrap') {
        refresh.reject(new ApiError(401, 'AUTH.INVALID_REFRESH_TOKEN', 'No cookie'));
        await waitFor(() => expect(get().status).toBe('unauthenticated'));
      } else {
        logoutMock.mockResolvedValueOnce(undefined);
        await act(() => session.signOut());
        expect(queryClient.getQueryData(['/me'])).toBeUndefined();
        expect(queryClient.getQueryData(['/admin/users'])).toBeUndefined();
        getMeMock.mockResolvedValueOnce(meResponse({ ...me, id: 'u2' }));
        await act(async () => {
          await session.signIn(tokenResponse('second'));
        });
        expect(get().user?.id).toBe('u2');
      }
      catalog.resolve(['Dune']);
      expect(await completion).toEqual([{ status: 'fulfilled', value: ['Dune'] }]);
      expect(queryClient.getQueryData(key)).toEqual(['Dune']);
      queryClient.clear();
    },
  );
});

describe('guest lookup during session changes', () => {
  const key = ['/orders/lookup/results', { page: 1 }];

  it('survives learning that nobody is signed in', async () => {
    const { session } = await loadModules();
    const queryClient = new QueryClient();
    const get = observeSession(session);
    refreshTokenMock.mockRejectedValueOnce(new ApiError(401, 'AUTH.INVALID_REFRESH_TOKEN', 'No'));
    queryClient.setQueryData(key, ['booking']);

    session.initSession({ navigate: vi.fn(), queryClient });

    await waitFor(() => expect(get().status).toBe('unauthenticated'));
    expect(queryClient.getQueryData(key)).toEqual(['booking']);
  });

  it('is cleared when an account signs out', async () => {
    const { session } = await loadModules();
    const queryClient = new QueryClient();
    const get = observeSession(session);
    refreshTokenMock.mockResolvedValueOnce(tokenResponse('first'));
    getMeMock.mockResolvedValueOnce(meResponse());
    session.initSession({ navigate: vi.fn(), queryClient });
    await waitFor(() => expect(get().status).toBe('authenticated'));
    queryClient.setQueryData(key, ['booking']);
    logoutMock.mockResolvedValueOnce(undefined);

    await act(() => session.signOut());

    expect(queryClient.getQueryData(key)).toBeUndefined();
  });
});

describe('initSession', () => {
  it('bootstraps to authenticated when the refresh cookie is valid', async () => {
    const { session } = await loadModules();
    refreshTokenMock.mockResolvedValue(tokenResponse('token-1'));
    getMeMock.mockResolvedValue(meResponse());
    const get = observeSession(session);
    const navigate = vi.fn();

    session.initSession({ navigate });

    await waitFor(() => expect(get().status).toBe('authenticated'));
    expect(get().user).toEqual(me);
    expect(getMeMock).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('falls back to unauthenticated when the refresh fails — no redirect', async () => {
    const { session, client } = await loadModules();
    refreshTokenMock.mockRejectedValue(
      new ApiError(401, 'AUTH.INVALID_REFRESH_TOKEN', 'Invalid token'),
    );
    const get = observeSession(session);
    const navigate = vi.fn();

    session.initSession({ navigate });

    await waitFor(() => expect(get().status).toBe('unauthenticated'));
    expect(get().user).toBeNull();
    expect(client.getAccessToken()).toBeUndefined();
    expect(navigate).not.toHaveBeenCalled();
    expect(getMeMock).not.toHaveBeenCalled();
  });

  it('is idempotent — a second call does not bootstrap again', async () => {
    const { session } = await loadModules();
    refreshTokenMock.mockResolvedValue(tokenResponse('token-1'));
    getMeMock.mockResolvedValue(meResponse());

    session.initSession({ navigate: vi.fn() });
    session.initSession({ navigate: vi.fn() });

    await waitFor(() => expect(getMeMock).toHaveBeenCalled());
    expect(getMeMock).toHaveBeenCalledTimes(1);
    expect(refreshTokenMock).toHaveBeenCalledTimes(1);
  });

  it('ignores a bootstrap refresh that rejects after signIn already succeeded', async () => {
    const { session, client } = await loadModules();
    const refresh = deferred<ReturnType<typeof tokenResponse>>();
    refreshTokenMock.mockReturnValue(refresh.promise);
    getMeMock.mockResolvedValue(meResponse());
    const get = observeSession(session);
    session.initSession({ navigate: vi.fn() });

    // The user signs in while the bootstrap refresh is still in flight.
    await session.signIn(tokenResponse('login-token'));
    expect(get().status).toBe('authenticated');

    // The stale bootstrap refresh now fails: it must not wipe the new session.
    refresh.reject(new ApiError(401, 'AUTH.INVALID_REFRESH_TOKEN', 'revoked'));
    await waitFor(() => expect(get().status).toBe('authenticated'));
    expect(get().user).toEqual(me);
    expect(client.getAccessToken()).toBe('login-token');
  });

  it('ignores a bootstrap /me that resolves after a signed-out message', async () => {
    const { session, channel } = await loadModules();
    refreshTokenMock.mockResolvedValue(tokenResponse('token-1'));
    const meRequest = deferred<ReturnType<typeof meResponse>>();
    getMeMock.mockReturnValue(meRequest.promise);
    const get = observeSession(session);
    session.initSession({ navigate: vi.fn() });

    await waitFor(() => expect(getMeMock).toHaveBeenCalled());
    fromPeer(channel(), { type: 'signed-out' });
    meRequest.resolve(meResponse());

    await waitFor(() => expect(get().status).toBe('unauthenticated'));
    expect(get().user).toBeNull();
  });

  it('ignores a refresh that resolves after a signed-out message', async () => {
    const { session, client, channel } = await loadModules();
    const refresh = deferred<ReturnType<typeof tokenResponse>>();
    refreshTokenMock.mockReturnValue(refresh.promise);
    const get = observeSession(session);
    session.initSession({ navigate: vi.fn() });

    await waitFor(() => expect(refreshTokenMock).toHaveBeenCalled());
    fromPeer(channel(), { type: 'signed-out' });
    refresh.resolve(tokenResponse('late-token'));

    await waitFor(() => expect(get().status).toBe('unauthenticated'));
    expect(client.getAccessToken()).toBeUndefined();
    expect(channel().posted).not.toContainEqual(expect.objectContaining({ type: 'refreshed' }));
  });
});

describe('unauthorized handler', () => {
  it('clears the session and redirects to login when refresh is revoked', async () => {
    const { session, client } = await loadModules();
    refreshTokenMock.mockResolvedValue(tokenResponse('token-1'));
    getMeMock.mockResolvedValue(meResponse());
    const get = observeSession(session);
    const navigate = vi.fn();
    session.initSession({ navigate });
    await waitFor(() => expect(get().status).toBe('authenticated'));

    // Now the refresh cookie is revoked: a Bearer 401 triggers the handler, and
    // the refresh inside it fails with INVALID_REFRESH_TOKEN.
    window.history.replaceState({}, '', '/account?tab=security');
    refreshTokenMock.mockRejectedValue(
      new ApiError(401, 'AUTH.INVALID_REFRESH_TOKEN', 'Session revoked'),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: 'Expired', code: 'AUTH.INVALID_TOKEN' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );

    await expect(client.apiFetch('/me')).rejects.toMatchObject({ status: 401 });

    await waitFor(() => expect(get().status).toBe('unauthenticated'));
    expect(client.getAccessToken()).toBeUndefined();
    expect(navigate).toHaveBeenCalledWith('/login?returnTo=%2Faccount%3Ftab%3Dsecurity');
  });

  it('does not retry a request whose 401 arrives under a different session', async () => {
    const { session, client } = await loadModules();
    const meB: Me = { ...me, id: 'u2', email: 'grace@example.com', fullName: 'Grace Hopper' };
    refreshTokenMock.mockResolvedValue(tokenResponse('token-a'));
    getMeMock.mockResolvedValue(meResponse());
    const get = observeSession(session);
    const navigate = vi.fn();
    session.initSession({ navigate });
    await waitFor(() => expect(get().status).toBe('authenticated'));

    // User A's request goes out, but the response is held back…
    const pending = deferred<Response>();
    const fetchMock = vi.fn().mockReturnValue(pending.promise);
    vi.stubGlobal('fetch', fetchMock);
    const request = client.apiFetch('/admin/users');
    request.catch(() => {});
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    // …and the tab switches to user B before A's 401 arrives.
    getMeMock.mockResolvedValue(meResponse(meB));
    await session.signIn(tokenResponse('token-b'));
    expect(get().status).toBe('authenticated');
    const refreshCalls = refreshTokenMock.mock.calls.length;

    pending.resolve(
      new Response(JSON.stringify({ message: 'Expired', code: 'AUTH.INVALID_TOKEN' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }),
    );

    // The request fails as-is: no retry under B's session, no refresh, no redirect.
    await expect(request).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(refreshTokenMock.mock.calls.length).toBe(refreshCalls);
    expect(client.getAccessToken()).toBe('token-b');
    expect(get().user).toEqual(meB);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('leaves the new session alone when the refresh fails after the session changed', async () => {
    const { session, client, channel } = await loadModules();
    refreshTokenMock.mockResolvedValue(tokenResponse('token-1'));
    getMeMock.mockResolvedValue(meResponse());
    const get = observeSession(session);
    const navigate = vi.fn();
    session.initSession({ navigate });
    await waitFor(() => expect(get().status).toBe('authenticated'));

    // A Bearer 401 starts a refresh that stays in flight…
    const refresh = deferred<ReturnType<typeof tokenResponse>>();
    refreshTokenMock.mockReturnValue(refresh.promise);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: 'Expired', code: 'AUTH.INVALID_TOKEN' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    const request = client.apiFetch('/me');
    request.catch(() => {});
    await waitFor(() => expect(refreshTokenMock).toHaveBeenCalledTimes(2));

    // …meanwhile another tab signs the user back in.
    fromPeer(channel(), { type: 'signed-in', accessToken: 'tab-token' });
    await waitFor(() => expect(get().status).toBe('authenticated'));

    // The old refresh must not clear or redirect the new session.
    refresh.reject(new ApiError(401, 'AUTH.INVALID_REFRESH_TOKEN', 'revoked'));
    await expect(request).rejects.toMatchObject({ status: 401 });
    await waitFor(() => expect(get().status).toBe('authenticated'));
    expect(client.getAccessToken()).toBe('tab-token');
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe('signIn', () => {
  it('stores the token, loads /me and becomes authenticated', async () => {
    const { session, client } = await loadModules();
    refreshTokenMock.mockRejectedValue(new ApiError(401, 'AUTH.INVALID_REFRESH_TOKEN', 'x'));
    session.initSession({ navigate: vi.fn() });
    getMeMock.mockResolvedValue(meResponse());
    const get = observeSession(session);

    const user = await session.signIn(tokenResponse('login-token'));

    expect(user).toEqual(me);
    expect(client.getAccessToken()).toBe('login-token');
    expect(get().status).toBe('authenticated');
    expect(get().user).toEqual(me);
  });

  it('clears the token and rethrows when /me fails', async () => {
    const { session, client } = await loadModules();
    session.initSession({ navigate: vi.fn() });
    getMeMock.mockRejectedValue(new ApiError(500, 'UNKNOWN', 'boom'));

    await expect(session.signIn(tokenResponse('login-token'))).rejects.toMatchObject({
      status: 500,
    });
    expect(client.getAccessToken()).toBeUndefined();
  });
});

describe('signOut', () => {
  async function signedIn(session: SessionModule, client: ClientModule) {
    refreshTokenMock.mockResolvedValue(tokenResponse('token-1'));
    getMeMock.mockResolvedValue(meResponse());
    session.initSession({ navigate: vi.fn() });
    const get = observeSession(session);
    await waitFor(() => expect(get().status).toBe('authenticated'));
    expect(client.getAccessToken()).toBe('token-1');
    return get;
  }

  it('calls logout and ends unauthenticated', async () => {
    const { session, client } = await loadModules();
    const get = await signedIn(session, client);
    logoutMock.mockResolvedValue(undefined);

    await session.signOut();

    expect(logoutMock).toHaveBeenCalledTimes(1);
    expect(get().status).toBe('unauthenticated');
    expect(client.getAccessToken()).toBeUndefined();
  });

  it('calls logoutAll while the bearer token is still set, then clears', async () => {
    const { session, client } = await loadModules();
    const get = await signedIn(session, client);
    let tokenAtCall: string | undefined;
    logoutAllMock.mockImplementation(async () => {
      tokenAtCall = client.getAccessToken();
    });

    await session.signOut({ all: true });

    expect(logoutAllMock).toHaveBeenCalledTimes(1);
    expect(tokenAtCall).toBe('token-1');
    expect(get().status).toBe('unauthenticated');
    expect(client.getAccessToken()).toBeUndefined();
  });

  it('rethrows a real logout failure and keeps the local session', async () => {
    const { session, client } = await loadModules();
    const get = await signedIn(session, client);
    logoutMock.mockRejectedValue(new ApiError(0, 'NETWORK_ERROR', 'Network request failed'));

    await expect(session.signOut()).rejects.toMatchObject({ status: 0 });
    expect(get().status).toBe('authenticated');
    expect(client.getAccessToken()).toBe('token-1');
  });

  it('clears locally and resolves when the session is already gone (401)', async () => {
    const { session, client } = await loadModules();
    const get = await signedIn(session, client);
    // Built from the fresh client module: instanceof must match the one session.ts sees.
    logoutAllMock.mockRejectedValue(
      new client.ApiError(401, 'AUTH.INVALID_TOKEN', 'Session already gone'),
    );

    await expect(session.signOut({ all: true })).resolves.toBeUndefined();
    expect(logoutAllMock).toHaveBeenCalledTimes(1);
    expect(get().status).toBe('unauthenticated');
    expect(client.getAccessToken()).toBeUndefined();
  });

  it('updates the cached user via updateSessionUser only when authenticated with the same user id', async () => {
    const { session, client } = await loadModules();
    const get = await signedIn(session, client);

    const updated = { ...get().user!, fullName: 'Updated Name' };
    act(() => {
      session.updateSessionUser(updated);
    });
    expect(get().user?.fullName).toBe('Updated Name');

    // A stale response from a different account must not overwrite the active session user.
    act(() => {
      session.updateSessionUser({ ...updated, id: 'u2', fullName: 'Different Account' });
    });
    expect(get().user?.id).toBe('u1');
    expect(get().user?.fullName).toBe('Updated Name');

    logoutMock.mockResolvedValue(undefined);
    await act(async () => {
      await session.signOut();
    });
    act(() => {
      session.updateSessionUser({ ...updated, fullName: 'Should Not Apply' });
    });
    expect(get().status).toBe('unauthenticated');
    expect(get().user).toBeNull();
  });
});
