import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import type { AuthMode, DocumentedErrorStatus, Route, RouteGroup } from '@/common/http';
import { errorResponses, SECURITY_SCHEME } from './registry';

type Security = Record<string, string[]>[];

const BEARER: Security = [{ [SECURITY_SCHEME.BEARER]: [] }];

const SECURITY: Record<AuthMode, Security> = {
  public: [],
  // Guests and signed-in users.
  optional: [{}, ...BEARER],
  authenticated: BEARER,
};

/** `/users` + `/:id` → `/users/{id}`; `/users` + `/` → `/users`. */
export function toOpenApiPath(prefix: string, path: string): string {
  const joined = `${prefix}${path}`.replace(/\/+$/, '') || '/';
  return joined.replace(/:(\w+)/g, '{$1}');
}

/** `errors` plus the statuses implied by the route's declaration. */
function errorStatusesOf(route: Route): DocumentedErrorStatus[] {
  const statuses = new Set<DocumentedErrorStatus>([...(route.errors ?? []), 429, 500]);
  if (route.request) statuses.add(400);
  if (route.request?.body) statuses.add(413);
  if (route.access.mode !== 'public') statuses.add(401);
  if (route.access.permission) statuses.add(403);
  return [...statuses].sort((a, b) => a - b);
}

export function registerRoutes(registry: OpenAPIRegistry, group: RouteGroup) {
  for (const route of group.routes) {
    const { body, query, params } = route.request ?? {};

    registry.registerPath({
      method: route.method,
      path: toOpenApiPath(group.prefix, route.path),
      operationId: route.operationId,
      summary: route.summary,
      description: route.description,
      tags: [group.tag],
      security: SECURITY[route.access.mode],
      request: route.request && {
        params,
        query,
        body: body && { required: true, content: { 'application/json': { schema: body } } },
      },
      responses: {
        [route.status ?? 200]: {
          description: route.response ? 'OK' : 'No content',
          headers: route.responseHeaders,
          content: route.response && { 'application/json': { schema: route.response } },
        },
        ...Object.fromEntries(errorStatusesOf(route).map((code) => [code, errorResponses[code]])),
      },
    });
  }
}
