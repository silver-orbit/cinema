import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import type { AuthMode, DocumentedErrorStatus, Route, RouteGroup } from '@/common/http';
import { REFRESH_COOKIE } from '@/modules/auth';
import { errorResponses, SECURITY_SCHEME } from './registry';

type Security = Record<string, string[]>[];

const BEARER: Security = [{ [SECURITY_SCHEME.BEARER]: [] }];

const REFRESH_COOKIE_SECURITY: Security = [{ [SECURITY_SCHEME.REFRESH_COOKIE]: [] }];

const SECURITY: Record<AuthMode, Security> = {
  public: [],
  // Guests and signed-in users.
  optional: [{}, ...BEARER],
  authenticated: BEARER,
};

/** `/admin/users` + `/:id` → `/admin/users/{id}`; `/admin/users` + `/` → `/admin/users`. */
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
    const { body, query, params, cookies, headers } = route.request ?? {};
    // The security scheme already documents the credential cookie.
    const cookieParams = route.cookieAuth ? cookies?.omit({ [REFRESH_COOKIE]: true }) : cookies;

    registry.registerPath({
      method: route.method,
      path: toOpenApiPath(group.prefix, route.path),
      operationId: route.operationId,
      summary: route.summary,
      description: route.description,
      tags: [group.tag],
      security: securityOf(route),
      request: route.request && {
        params,
        query,
        cookies: cookieParams,
        headers,
        body: body && {
          required: !body.safeParse(undefined).success,
          content: { 'application/json': { schema: body } },
        },
      },
      responses: {
        [route.status ?? 200]: {
          description: successDescription(route),
          headers: route.responseHeaders,
          content: successContent(route),
        },
        ...Object.fromEntries(errorStatusesOf(route).map((code) => [code, errorResponses[code]])),
      },
    });
  }
}

function successDescription(route: Route): string {
  if (route.status === 202) return 'Accepted';
  return route.response || route.stream ? 'OK' : 'No content';
}

function successContent(route: Route) {
  if (route.stream) return { 'text/event-stream': { schema: { type: 'string' as const } } };
  return route.response && { 'application/json': { schema: route.response } };
}

function securityOf(route: Route): Security {
  if (route.paymentCallback) return [{ [SECURITY_SCHEME.CALLBACK]: [] }];
  if (route.cookieAuth === 'required') return REFRESH_COOKIE_SECURITY;
  if (route.cookieAuth === 'optional') return [{}, ...REFRESH_COOKIE_SECURITY];
  return SECURITY[route.access.mode];
}
