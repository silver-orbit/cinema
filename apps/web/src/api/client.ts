import { errorResponseSchema, REQUEST_ID_HEADER, type ErrorDetail } from '@repo/contracts';

export const API_BASE = import.meta.env.VITE_API_BASE ?? '/api/v1';

const errorPayloadSchema = errorResponseSchema
  .pick({ message: true, code: true, errors: true, requestId: true })
  .partial();

/** Parses HTTP `Retry-After` (delta seconds or HTTP-date) into remaining whole seconds. */
export function parseRetryAfter(value: string | null, nowMs = Date.now()): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return seconds > 0 ? seconds : undefined;
  }
  const timestamp = Date.parse(trimmed);
  if (Number.isNaN(timestamp)) return undefined;
  const seconds = Math.ceil((timestamp - nowMs) / 1000);
  return seconds > 0 ? seconds : undefined;
}

/** Error thrown for every non-2xx response, shaped after docs/architecture/api-contract.md. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly errors: ErrorDetail[] = [],
    readonly requestId?: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function toApiError(res: Response, body: unknown): ApiError {
  const { data: error } = errorPayloadSchema.safeParse(body);
  return new ApiError(
    res.status,
    error?.code ?? 'UNKNOWN',
    error?.message ?? `Request failed with status ${res.status}`,
    error?.errors,
    error?.requestId ?? res.headers.get(REQUEST_ID_HEADER) ?? undefined,
    parseRetryAfter(res.headers.get('Retry-After')),
  );
}

let accessToken: string | undefined;

export function getAccessToken() {
  return accessToken;
}

/** Access tokens live in memory only (security requirement 3.1). */
export function setAccessToken(token: string | undefined) {
  accessToken = token;
}

/** Called when a request is sent; the returned function handles a Bearer 401 for that
 * request, so it can refuse to retry if the session changed while it was in flight. */
type UnauthorizedHandler = () => (failedToken: string) => Promise<string | undefined>;

let unauthorizedHandler: UnauthorizedHandler | undefined;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | undefined) {
  unauthorizedHandler = handler;
}

/** Endpoints where a 401 is an answer (or a non-Bearer session check), not an expired Bearer token — never retry them. */
const NO_RETRY_PATHS = new Set(['/auth/login', '/auth/google', '/auth/refresh', '/auth/logout']);

function isNoRetryPath(path: string): boolean {
  return (
    NO_RETRY_PATHS.has(path) || path === '/orders/lookup' || path.startsWith('/orders/lookup/')
  );
}

/** `anonymous` leaves the signed-in account out, for guest actions that rely on their own cookie. */
export type ApiRequestInit = RequestInit & { anonymous?: boolean };

/** Fetch wrapper used by the generated client (orval mutator). Returns the parsed body. */
export async function apiFetch<T>(
  url: string,
  { anonymous = false, ...options }: ApiRequestInit = {},
): Promise<T> {
  const send = async (token: string | undefined): Promise<T> => {
    const headers = new Headers(options.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);

    let res: Response;
    try {
      res = await fetch(`${API_BASE}${url}`, { ...options, headers, credentials: 'include' });
    } catch {
      throw new ApiError(0, 'NETWORK_ERROR', 'Network request failed');
    }

    const body: unknown = res.status === 204 ? undefined : await res.json().catch(() => undefined);

    if (!res.ok) {
      throw toApiError(res, body);
    }

    return body as T;
  };

  const sentToken = anonymous ? undefined : accessToken;
  const onUnauthorized = sentToken !== undefined ? unauthorizedHandler?.() : undefined;
  try {
    return await send(sentToken);
  } catch (error) {
    const path = url.split('?')[0];
    if (
      error instanceof ApiError &&
      error.status === 401 &&
      sentToken !== undefined &&
      !isNoRetryPath(path) &&
      onUnauthorized
    ) {
      const next = await onUnauthorized(sentToken);
      if (next !== undefined) return send(next);
    }
    throw error;
  }
}

/** Like `apiFetch` for streamed answers: signs in and refreshes, but leaves the body unread. */
export async function apiStreamFetch(url: RequestInfo | URL, init: RequestInit = {}) {
  const send = (token: string | undefined) => {
    const headers = new Headers(init.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return fetch(url, { ...init, headers });
  };

  const sentToken = accessToken;
  const onUnauthorized = sentToken ? unauthorizedHandler?.() : undefined;
  let res = await send(sentToken);
  if (res.status === 401 && sentToken && onUnauthorized) {
    const next = await onUnauthorized(sentToken);
    if (next) res = await send(next);
  }
  if (!res.ok) throw toApiError(res, await res.json().catch(() => undefined));
  return res;
}
