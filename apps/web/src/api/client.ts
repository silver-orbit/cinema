import { errorResponseSchema, REQUEST_ID_HEADER, type ErrorDetail } from '@repo/contracts';

const API_BASE = import.meta.env.VITE_API_BASE ?? '/api/v1';

const errorPayloadSchema = errorResponseSchema
  .pick({ message: true, code: true, errors: true, requestId: true })
  .partial();

/** Error thrown for every non-2xx response, shaped after docs/architecture/api-contract.md. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly errors: ErrorDetail[] = [],
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let accessToken: string | undefined;

export function getAccessToken() {
  return accessToken;
}

/** Access tokens live in memory only (security requirement 3.1). */
export function setAccessToken(token: string | undefined) {
  accessToken = token;
}

/** Called on a Bearer-token 401: should return a fresh access token, or undefined to give up. */
let unauthorizedHandler: ((failedToken: string) => Promise<string | undefined>) | undefined;

export function setUnauthorizedHandler(
  handler: ((failedToken: string) => Promise<string | undefined>) | undefined,
) {
  unauthorizedHandler = handler;
}

/** Endpoints where a 401 is an answer, not an expired token — never retry them. */
const NO_RETRY_PATHS = new Set(['/auth/login', '/auth/google', '/auth/refresh', '/auth/logout']);

/** Fetch wrapper used by the generated client (orval mutator). Returns the parsed body. */
export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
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
      const { data: error } = errorPayloadSchema.safeParse(body);
      throw new ApiError(
        res.status,
        error?.code ?? 'UNKNOWN',
        error?.message ?? `Request failed with status ${res.status}`,
        error?.errors,
        error?.requestId ?? res.headers.get(REQUEST_ID_HEADER) ?? undefined,
      );
    }

    return body as T;
  };

  const sentToken = accessToken;
  try {
    return await send(sentToken);
  } catch (error) {
    const path = url.split('?')[0];
    if (
      error instanceof ApiError &&
      error.status === 401 &&
      sentToken !== undefined &&
      !NO_RETRY_PATHS.has(path) &&
      unauthorizedHandler
    ) {
      const next = await unauthorizedHandler(sentToken);
      if (next !== undefined) return send(next);
    }
    throw error;
  }
}
