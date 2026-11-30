import { GatewayTimeoutException, ServiceUnavailableException } from '../errors';

const REQUEST_ID_HEADER = 'x-request-id';

export type ServiceClientOptions = {
  /** Base URL of the other service, for example http://payment:3001/api/v1 */
  baseUrl: string;
  timeoutMs?: number;
  /** Headers sent on every call, for example an API key. */
  headers?: Record<string, string>;
};

export type ServiceRequest = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  /** Request id of the incoming request (`req.id`), forwarded so logs of both services match. */
  requestId?: string;
};

export type ServiceResponse<T> = { ok: boolean; status: number; body: T };

/**
 * Small fetch wrapper for calls between services. Non-2xx answers are returned, not thrown, so
 * the caller decides what each error code means. Only transport failures throw:
 * timeout → GatewayTimeoutException (504), unreachable → ServiceUnavailableException (503).
 */
export function createServiceClient({ baseUrl, timeoutMs = 5000, headers }: ServiceClientOptions) {
  return async function call<T>(
    path: string,
    { method = 'GET', body, headers: extra, requestId }: ServiceRequest = {},
  ): Promise<ServiceResponse<T>> {
    const requestHeaders: Record<string, string> = {
      accept: 'application/json',
      ...headers,
      ...extra,
    };
    if (body !== undefined) requestHeaders['content-type'] = 'application/json';
    if (requestId) requestHeaders[REQUEST_ID_HEADER] = requestId;

    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: requestHeaders,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        throw new GatewayTimeoutException({ cause: error });
      }
      throw new ServiceUnavailableException({ cause: error });
    }

    const text = await response.text();
    return {
      ok: response.ok,
      status: response.status,
      body: (text ? JSON.parse(text) : null) as T,
    };
  };
}

export type ServiceClient = ReturnType<typeof createServiceClient>;
