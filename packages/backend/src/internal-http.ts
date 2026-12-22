import type { Express, RequestHandler } from 'express';
import type { z } from 'zod';
import {
  requireServiceToken,
  type ServiceScope,
  type ServiceTokenOptions,
} from './http/service-token';

export const API_PREFIX = '/api/v1';

export type InternalRoute = {
  method: 'get' | 'post';
  path: string;
  operationId: string;
  summary: string;
  scope: ServiceScope | null;
  params?: z.ZodObject;
  query?: z.ZodObject;
  body?: z.ZodType;
  response: z.ZodType;
  status: 200 | 202;
  errors: readonly number[];
  developmentOnly?: boolean;
};

export type Endpoint = { route: InternalRoute; handler: RequestHandler };

export function mountEndpoints(
  app: Express,
  endpoints: Endpoint[],
  auth: Omit<ServiceTokenOptions, 'scope'>,
) {
  for (const { route, handler } of endpoints) {
    const guards = route.scope ? [requireServiceToken({ ...auth, scope: route.scope })] : [];
    app[route.method](API_PREFIX + route.path, ...guards, handler);
  }
}
