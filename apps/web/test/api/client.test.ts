import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch, setAccessToken } from '@/api/client';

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
});
