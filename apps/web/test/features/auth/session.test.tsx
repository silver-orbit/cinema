import { render, waitFor } from '@testing-library/react';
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
  emailVerified: true,
  hasPassword: true,
  createdAt: '2026-01-01T00:00:00Z',
};

const tokenResponse = (accessToken: string) => ({
  success: true as const,
  data: { accessToken, tokenType: 'Bearer' as const, expiresIn: 900 },
  message: 'ok',
  timestamp: '2026-01-01T00:00:00Z',
});

type SessionModule = typeof import('@/features/auth/session');
type ClientModule = typeof import('@/api/client');

/** Inert BroadcastChannel: posts go nowhere, so no channel survives between tests. */
class FakeBroadcastChannel {
  onmessage: ((event: MessageEvent) => void) | null = null;
  postMessage() {}
  close() {}
}

async function loadModules(): Promise<{ session: SessionModule; client: ClientModule }> {
  vi.resetModules();
  vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel);
  const [session, client] = await Promise.all([
    import('@/features/auth/session'),
    import('@/api/client'),
  ]);
  return { session, client };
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

describe('initSession', () => {
  it('bootstraps to authenticated when the refresh cookie is valid', async () => {
    const { session } = await loadModules();
    refreshTokenMock.mockResolvedValue(tokenResponse('token-1'));
    getMeMock.mockResolvedValue({
      success: true,
      data: me,
      message: 'ok',
      timestamp: '2026-01-01T00:00:00Z',
    });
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
    getMeMock.mockResolvedValue({
      success: true,
      data: me,
      message: 'ok',
      timestamp: '2026-01-01T00:00:00Z',
    });

    session.initSession({ navigate: vi.fn() });
    session.initSession({ navigate: vi.fn() });

    await waitFor(() => expect(getMeMock).toHaveBeenCalled());
    expect(getMeMock).toHaveBeenCalledTimes(1);
    expect(refreshTokenMock).toHaveBeenCalledTimes(1);
  });
});

describe('unauthorized handler', () => {
  it('clears the session and redirects to login when refresh is revoked', async () => {
    const { session, client } = await loadModules();
    refreshTokenMock.mockResolvedValue(tokenResponse('token-1'));
    getMeMock.mockResolvedValue({
      success: true,
      data: me,
      message: 'ok',
      timestamp: '2026-01-01T00:00:00Z',
    });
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
});

describe('signIn', () => {
  it('stores the token, loads /me and becomes authenticated', async () => {
    const { session, client } = await loadModules();
    refreshTokenMock.mockRejectedValue(new ApiError(401, 'AUTH.INVALID_REFRESH_TOKEN', 'x'));
    session.initSession({ navigate: vi.fn() });
    getMeMock.mockResolvedValue({
      success: true,
      data: me,
      message: 'ok',
      timestamp: '2026-01-01T00:00:00Z',
    });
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
    getMeMock.mockResolvedValue({
      success: true,
      data: me,
      message: 'ok',
      timestamp: '2026-01-01T00:00:00Z',
    });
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

  it('swallows a logout API error in default mode but still clears', async () => {
    const { session, client } = await loadModules();
    await signedIn(session, client);
    logoutMock.mockRejectedValue(new ApiError(500, 'UNKNOWN', 'boom'));

    await expect(session.signOut()).resolves.toBeUndefined();
    expect(client.getAccessToken()).toBeUndefined();
  });

  it('rethrows a logoutAll API error after clearing', async () => {
    const { session, client } = await loadModules();
    await signedIn(session, client);
    logoutAllMock.mockRejectedValue(new ApiError(500, 'UNKNOWN', 'boom'));

    await expect(session.signOut({ all: true })).rejects.toMatchObject({ status: 500 });
    expect(client.getAccessToken()).toBeUndefined();
  });
});
