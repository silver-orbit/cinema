import { errorResponseSchema, REQUEST_ID_HEADER, type ErrorDetail } from '@repo/contracts';

const API_BASE = import.meta.env.VITE_API_BASE ?? '/api/v1';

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

let accessToken: string | undefined;

/** Access tokens live in memory only (security requirement 3.1). */
export function setAccessToken(token: string | undefined) {
  accessToken = token;
}

/** Fetch wrapper used by the generated client (orval mutator). Returns the parsed body. */
export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);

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
      parseRetryAfter(res.headers.get('Retry-After')),
    );
  }

  return body as T;
}
