import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch, parseRetryAfter, setAccessToken } from '@/api/client';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => {
  vi.unstubAllGlobals();
  setAccessToken(undefined);
});

describe('apiFetch', () => {
  it('prefixes the API base and returns the body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ success: true, data: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/users')).resolves.toEqual({ success: true, data: [] });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/users');
  });

  it('sends the in-memory access token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({}));
    vi.stubGlobal('fetch', fetchMock);
    setAccessToken('token-1');

    await apiFetch('/users');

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

    const error = await apiFetch('/users').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, code: 'VALIDATION', requestId: 'req-1' });
    expect((error as ApiError).errors[0].field).toBe('limit');
  });

  it('turns network failures into ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(apiFetch('/users')).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('falls back when an error response does not match the contract', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ code: 502 }, 502)));

    await expect(apiFetch('/users')).rejects.toMatchObject({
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
