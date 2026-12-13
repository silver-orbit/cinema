import { errorResponseSchema, REQUEST_ID_HEADER, successResponseSchema } from '@repo/contracts';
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

/**
 * Calls another service and returns `data` of its success envelope, checked against `schema`.
 * Throws ServiceCallException for an error envelope (check `body.code`), GatewayTimeoutException
 * on timeout and ServiceUnavailableException for anything else (unreachable, unexpected shape).
 */
export function createServiceClient({ baseUrl, timeoutMs = 5000, headers }: ServiceClientOptions) {
  const http = axios.create({ baseURL: baseUrl, timeout: timeoutMs, headers });

  return async function call<S extends z.ZodType>(
    schema: S,
    { requestId, ...config }: ServiceRequest,
  ): Promise<z.output<S>> {
    const headers = requestId
      ? { ...config.headers, [REQUEST_ID_HEADER]: requestId }
      : config.headers;
    try {
      const response = await http.request<unknown>({ ...config, headers });
      return schema.parse(envelopeSchema.parse(response.data).data);
    } catch (error) {
      throw toServiceException(error);
    }
  };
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
