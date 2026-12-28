import type { Request, RequestHandler, Response } from 'express';
import type { z } from 'zod';
import {
  readAuth,
  resolveAccess,
  type AccessPolicy,
  type AuthFor,
  type RouteAccess,
} from './route-access';
import type { HttpMethod, RouteErrorStatus, SuccessStatus } from './route-options';

type RequestSchemas = {
  body?: z.ZodType;
  query?: z.ZodObject;
  params?: z.ZodObject;
  cookies?: z.ZodObject;
  headers?: z.ZodObject;
};

type RequestPart = keyof RequestSchemas;

/** Each part parsed, or undefined when the route declares no schema for it. */
type Parsed<S extends RequestSchemas> = {
  [K in RequestPart]: S extends Record<K, infer T extends z.ZodType> ? z.output<T> : undefined;
};

/** What every route declares, whatever its schemas. Read by `mountRoutes` and the OpenAPI spec. */
type RouteSpec = {
  method: HttpMethod;
  /** Relative to the group prefix: `/`, `/:id`. */
  path: string;
  /** Name of the generated web client function. */
  operationId: string;
  summary: string;
  /** Refresh-cookie security in OpenAPI. Runtime cookie checks belong to the handler. */
  paymentCallback?: boolean;
  cookieAuth?: 'required' | 'optional';
  description?: string;
  /** Runs before authentication. */
  before?: RequestHandler[];
  /** Also verify the current session for signed-in callers of optional-auth writes. */
  checkSessionIfPresent?: boolean;
  /** Runs after authorization, so it can key on `req.auth`. */
  rateLimit?: RequestHandler[];
  request?: RequestSchemas;
  /** Omit for 204 (and bodyless 202). */
  response?: z.ZodType;
  /** Headers of the success response, for the spec only: the handler sets them. */
  responseHeaders?: z.ZodObject;
  status?: SuccessStatus;
  /** The handler writes a `text/event-stream` response itself. */
  stream?: boolean;
  errors?: RouteErrorStatus[];
};

type RouteConfig<
  A extends RouteAccess,
  S extends RequestSchemas,
  R extends z.ZodType | undefined,
> = Omit<RouteSpec, 'request' | 'response'> & {
  access: A;
  request?: S;
  response?: R;
  handler: (
    input: Parsed<S> & { auth: AuthFor<A>; req: Request; res: Response },
  ) => Promise<R extends z.ZodType ? z.output<R> : void>;
};

export type Route = RouteSpec & {
  access: AccessPolicy;
  /** Parses the request and calls the handler. */
  run(req: Request, res: Response): Promise<unknown>;
};

/** Declares one endpoint; the handler's types are inferred from `access` and the schemas. */
export function route<
  A extends RouteAccess,
  S extends RequestSchemas = Record<never, never>,
  R extends z.ZodType | undefined = undefined,
>({ access, handler, ...spec }: RouteConfig<A, S, R>): Route {
  const policy = resolveAccess(access);
  return {
    ...spec,
    access: policy,
    run(req, res) {
      const auth = readAuth(policy, req) as AuthFor<A>;
      return handler({ ...parseRequest(spec.request, req), auth, req, res });
    },
  };
}

function parseRequest<S extends RequestSchemas>(schemas: S | undefined, req: Request): Parsed<S> {
  return {
    body: schemas?.body?.parse(req.body),
    query: schemas?.query?.parse(req.query),
    params: schemas?.params?.parse(req.params),
    headers: schemas?.headers?.parse(req.headers),
    cookies: schemas?.cookies?.parse(req.cookies ?? {}),
  } as Parsed<S>;
}
