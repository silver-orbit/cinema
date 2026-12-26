import {
  errorResponseSchema,
  paginatedResponseSchema,
  REQUEST_ID_HEADER,
  successResponseSchema,
  type Page,
} from '@repo/contracts';
import axios, { isAxiosError, type AxiosRequestConfig } from 'axios';
import { z } from 'zod';
import { AppException, GatewayTimeoutException, ServiceUnavailableException } from '../errors';

export type ServiceClientOptions = {
  /** Base URL of the other service, for example http://payment:3001/api/v1 */
  baseUrl: string;
  timeoutMs?: number;
  /** Headers sent on every call, for example an API key. */
  headers?: Record<string, string>;
};

export type ServiceRequest = AxiosRequestConfig & {
  /** Request id of the incoming request (`req.id`), forwarded so logs of both services match. */
  requestId?: string;
};

export type ServiceErrorBody = z.infer<typeof errorResponseSchema>;

/** The other service answered with an error envelope. Unhandled, it becomes a 503. */
export class ServiceCallException extends ServiceUnavailableException {
  readonly status: number;
  readonly body: ServiceErrorBody;

  constructor(status: number, body: ServiceErrorBody, cause: unknown) {
    super({ cause });
    this.status = status;
    this.body = body;
  }
}

// The envelope is checked first, then `data` with the caller's schema so its type is inferred.
const envelopeSchema = successResponseSchema(z.unknown());
const pageEnvelopeSchema = paginatedResponseSchema(z.unknown());

/**
 * Calls another service and returns `data` of its success envelope, checked against `schema`.
 * Throws ServiceCallException for an error envelope (check `body.code`), GatewayTimeoutException
 * on timeout and ServiceUnavailableException for anything else (unreachable, unexpected shape).
 * `call.page` does the same for a list, with `schema` checking each item.
 */
export function createServiceClient({ baseUrl, timeoutMs = 5000, headers }: ServiceClientOptions) {
  const http = axios.create({ baseURL: baseUrl, timeout: timeoutMs, headers });

  async function send<T>(
    { requestId, ...config }: ServiceRequest,
    parse: (body: unknown) => T,
  ): Promise<T> {
    const headers = requestId
      ? { ...config.headers, [REQUEST_ID_HEADER]: requestId }
      : config.headers;
    try {
      const response = await http.request<unknown>({ ...config, headers });
      return parse(response.data);
    } catch (error) {
      throw toServiceException(error);
    }
  }

  function call<S extends z.ZodType>(schema: S, request: ServiceRequest): Promise<z.output<S>> {
    return send(request, (body) => schema.parse(envelopeSchema.parse(body).data));
  }

  function page<S extends z.ZodType>(item: S, request: ServiceRequest): Promise<Page<z.output<S>>> {
    return send(request, (body) => {
      const { data, meta } = pageEnvelopeSchema.parse(body);
      const { page, limit, total } = meta;
      return { items: z.array(item).parse(data), page, limit, total };
    });
  }

  return Object.assign(call, { page });
}

function toServiceException(error: unknown): AppException {
  if (isAxiosError(error)) {
    if (error.code === 'ECONNABORTED') return new GatewayTimeoutException({ cause: error });

    const { response } = error;
    const body = errorResponseSchema.safeParse(response?.data);
    if (response && body.success) {
      return new ServiceCallException(response.status, body.data, error);
    }
  }
  // Unreachable service, an answer in another shape (HTML 502, wrong data) or anything else.
  return new ServiceUnavailableException({ cause: error });
}

export type ServiceClient = ReturnType<typeof createServiceClient>;
