import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  apiFetch,
  apiStreamFetch,
  getAccessToken,
  parseRetryAfter,
  setAccessToken,
  setUnauthorizedHandler,
} from '@/api/client';
import { createRefresher } from '@/features/auth/refresh';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  vi.unstubAllGlobals();
  setAccessToken(undefined);
  setUnauthorizedHandler(undefined);
});

describe('apiFetch', () => {
  it('prefixes the API base and returns the body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ success: true, data: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/admin/users')).resolves.toEqual({ success: true, data: [] });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/admin/users');
  });

  it('sends the in-memory access token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({}));
    vi.stubGlobal('fetch', fetchMock);
    setAccessToken('token-1');

    await apiFetch('/admin/users');

    const headers = fetchMock.mock.calls[0][1].headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer token-1');
  });

  it('throws ApiError shaped from the error contract', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        json(
          {
            success: false,
            message: 'Validation failed',
            code: 'VALIDATION',
            errors: [{ field: 'limit', message: 'Too big' }],
            requestId: 'req-1',
          },
          400,
        ),
      ),
    );

    const error = await apiFetch('/admin/users').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, code: 'VALIDATION', requestId: 'req-1' });
    expect((error as ApiError).errors[0].field).toBe('limit');
  });

  it('turns network failures into ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(apiFetch('/admin/users')).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });

  it('falls back when an error response does not match the contract', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ code: 502 }, 502)));

    await expect(apiFetch('/admin/users')).rejects.toMatchObject({
      status: 502,
      code: 'UNKNOWN',
      errors: [],
    });
  });

  it('extracts Retry-After seconds onto ApiError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            success: false,
            code: 'TOO_MANY_REQUESTS',
            message: 'Rate limited',
          }),
          {
            status: 429,
            headers: { 'content-type': 'application/json', 'Retry-After': '45' },
          },
        ),
      ),
    );

    const error = await apiFetch('/auth/password/forgot').catch((e: unknown) => e);

    expect(error).toMatchObject({ status: 429, code: 'TOO_MANY_REQUESTS', retryAfterSeconds: 45 });
  });

  describe('401 refresh-and-retry', () => {
    const expiredOnlyFetch = () =>
      vi.fn().mockImplementation((_url: string, options: RequestInit) => {
        const headers = new Headers(options.headers);
        if (headers.get('Authorization') === 'Bearer fresh-token') {
          return Promise.resolve(json({ ok: true }));
        }
        return Promise.resolve(json({ message: 'Expired', code: 'AUTH.INVALID_TOKEN' }, 401));
      });

    it('refreshes once and retries all concurrent 401 requests with the new token', async () => {
      const fetchMock = expiredOnlyFetch();
      vi.stubGlobal('fetch', fetchMock);
      setAccessToken('stale-token');
      const refresh = vi.fn().mockResolvedValue('fresh-token');
      const refresher = createRefresher({
        refresh,
        getToken: getAccessToken,
        setToken: setAccessToken,
      });
      const handler = vi.fn().mockImplementation((failed: string) => refresher.refresh(failed));
      setUnauthorizedHandler(() => handler);

      const results = await Promise.all([
        apiFetch('/me'),
        apiFetch('/admin/users'),
        apiFetch('/bookings'),
      ]);

      expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(handler).toHaveBeenCalledTimes(3);
      expect(handler).toHaveBeenCalledWith('stale-token');
      const retried = fetchMock.mock.calls.filter(
        (call) => (call[1].headers as Headers).get('Authorization') === 'Bearer fresh-token',
      );
      expect(retried).toHaveLength(3);
    });

    it('does not retry a second 401 after the refresh', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ message: 'Nope' }, 401)));
      setAccessToken('stale-token');
      const handler = vi.fn().mockResolvedValue('still-bad');
      setUnauthorizedHandler(() => handler);

      await expect(apiFetch('/me')).rejects.toMatchObject({ status: 401 });
      expect(handler).toHaveBeenCalledTimes(1);
      expect(handler).toHaveBeenCalledWith('stale-token');
    });

    it('does not retry auth endpoints — a login 401 is an answer', async () => {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValue(
            json({ message: 'Bad credentials', code: 'AUTH.INVALID_CREDENTIALS' }, 401),
          ),
      );
      setAccessToken('some-token');
      const handler = vi.fn();
      setUnauthorizedHandler(() => handler);

      await expect(apiFetch('/auth/login', { method: 'POST', body: '{}' })).rejects.toMatchObject({
        status: 401,
        code: 'AUTH.INVALID_CREDENTIALS',
      });
      expect(handler).not.toHaveBeenCalled();
    });

    it('does not trigger bearer token refresh on guest booking lookup 401 responses', async () => {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValue(
            json({ message: 'Lookup session required', code: 'UNAUTHORIZED' }, 401),
          ),
      );
      setAccessToken('customer-token');
      const handler = vi.fn();
      setUnauthorizedHandler(() => handler);

      await expect(apiFetch('/orders/lookup/results?page=1&limit=20')).rejects.toMatchObject({
        status: 401,
      });
      await expect(
        apiFetch('/orders/lookup/results/e9a25399-ca49-4b36-aebd-74aebcb21181'),
      ).rejects.toMatchObject({
        status: 401,
      });
      expect(handler).not.toHaveBeenCalled();
    });

    it('does not retry when no bearer token was sent', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ message: 'Nope' }, 401)));
      const handler = vi.fn();
      setUnauthorizedHandler(() => handler);

      await expect(apiFetch('/me')).rejects.toMatchObject({ status: 401 });
      expect(handler).not.toHaveBeenCalled();
    });

    it('captures the handler context at send time — a stale request is not retried', async () => {
      // The request is sent while "stale" is false; the flag flips before the 401
      // arrives, and the context the factory captured at send time must win.
      let stale = false;
      const first = deferred<Response>();
      const fetchMock = vi
        .fn()
        .mockImplementationOnce(() => first.promise)
        .mockResolvedValue(json({ ok: true }));
      vi.stubGlobal('fetch', fetchMock);
      setAccessToken('token-a');
      const handler = vi.fn();
      setUnauthorizedHandler(() => async (failed: string) => {
        if (stale) return undefined;
        return handler(failed);
      });

      const request = apiFetch('/me');
      stale = true;
      first.resolve(json({ message: 'Expired' }, 401));

      await expect(request).rejects.toMatchObject({ status: 401 });
      expect(handler).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('rethrows the original error when the handler gives up', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ message: 'Nope' }, 401)));
      setAccessToken('stale-token');
      const handler = vi.fn().mockResolvedValue(undefined);
      setUnauthorizedHandler(() => handler);

      await expect(apiFetch('/me')).rejects.toMatchObject({ status: 401 });
    });
  });
});

describe('parseRetryAfter', () => {
  it('parses delta seconds and HTTP dates, ignoring invalid or non-positive values', () => {
    const now = Date.UTC(2026, 11, 10, 12, 0, 0);
    expect(parseRetryAfter('30', now)).toBe(30);
    expect(parseRetryAfter('Thu, 10 Dec 2026 12:01:00 GMT', now)).toBe(60);
    expect(parseRetryAfter('0', now)).toBeUndefined();
    expect(parseRetryAfter('not-a-date', now)).toBeUndefined();
    expect(parseRetryAfter(null, now)).toBeUndefined();
  });
});

describe('apiStreamFetch', () => {
  it('returns the response unread', async () => {
    setAccessToken('token-1');
    const fetchMock = vi.fn().mockResolvedValue(new Response('data: 1'));
    vi.stubGlobal('fetch', fetchMock);

    const res = await apiStreamFetch('/api/v1/ai/chat', { method: 'POST' });

    expect(res.bodyUsed).toBe(false);
    const headers = fetchMock.mock.calls[0][1].headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer token-1');
  });

  it('refreshes an expired token once and sends the question again', async () => {
    setAccessToken('old');
    setUnauthorizedHandler(() => () => Promise.resolve('new'));
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(new Response('data: 1'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiStreamFetch('/chat')).resolves.toMatchObject({ status: 200 });
    const headers = fetchMock.mock.calls[1][1].headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer new');
  });

  it('throws ApiError for a rejected request', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ code: 'TOO_MANY_REQUESTS' }, 429)));
    await expect(apiStreamFetch('/chat')).rejects.toMatchObject({ status: 429 });
  });
});
