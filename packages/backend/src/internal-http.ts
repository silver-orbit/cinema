import type { Express, RequestHandler } from 'express';
import type { z } from 'zod';
import {
  requireServiceToken,
  type ServiceScope,
  type ServiceTokenOptions,
} from './http/service-token';
import type { NodeEnv } from './node-env';

export const API_PREFIX = '/api/v1';

export type InternalRoute = {
  method: 'get' | 'post' | 'patch' | 'delete';
  path: string;
  operationId: string;
  summary: string;
  scope: ServiceScope | null;
  params?: z.ZodObject;
  query?: z.ZodObject;
  body?: z.ZodType;
  response: z.ZodType;
  /** Default `application/json`. */
  contentType?: string;
  status: 200 | 202;
  errors: readonly number[];
  developmentOnly?: boolean;
};

export type Endpoint = { route: InternalRoute; handler: RequestHandler };

export type MountEndpointsOptions = Omit<ServiceTokenOptions, 'scope'> & {
  nodeEnv?: NodeEnv;
};

export function mountEndpoints(app: Express, endpoints: Endpoint[], auth: MountEndpointsOptions) {
  for (const { route, handler } of endpoints) {
    if (route.developmentOnly && auth.nodeEnv === 'production') {
      continue;
    }
    const guards = route.scope ? [requireServiceToken({ ...auth, scope: route.scope })] : [];
    app[route.method](API_PREFIX + route.path, ...guards, handler);
  }
}
