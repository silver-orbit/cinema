import type { Route } from './route';

export type RouteGroup = {
  /** e.g. `/admin/users`. */
  prefix: string;
  tag: string;
  routes: Route[];
};

const PATH = /^\/$|^(\/([a-z0-9-]+|:[a-zA-Z]\w*))+$/;
const PATH_PARAM = /:(\w+)/g;

/** Fails fast on mistakes that would give a wrong spec or a dead route. */
export function defineRoutes(prefix: string, tag: string, routes: Route[]): RouteGroup {
  for (const r of routes) {
    const name = `${r.method.toUpperCase()} ${prefix}${r.path}`;
    if (!PATH.test(r.path)) throw new Error(`${name}: unsupported path syntax`);

    if (r.status === 204 && r.response) {
      throw new Error(`${name}: a 204 route has no response schema`);
    }
    if (r.status !== 202 && r.status !== 204 && !r.response && !r.stream) {
      throw new Error(`${name}: only 202, 204 and stream routes may omit a response schema`);
    }

    const inPath = [...r.path.matchAll(PATH_PARAM)].map((m) => m[1]).sort();
    const inSchema = Object.keys(r.request?.params?.shape ?? {}).sort();
    if (inPath.join() !== inSchema.join()) {
      throw new Error(
        `${name}: path params [${inPath}] do not match the params schema [${inSchema}]`,
      );
    }
  }
  return { prefix, tag, routes };
}

/** `GET /admin/users/:id` and `GET /admin/users/:userId` are the same route to Express. */
const routeKey = (method: string, prefix: string, path: string) =>
  `${method} ${prefix}${path}`.replace(/\/$/, '').replace(PATH_PARAM, ':');

/** Throws on duplicate routes (whatever the param names) or operationIds across the API. */
export function checkRouteGroups(groups: RouteGroup[]) {
  const keys = new Set<string>();
  const operationIds = new Set<string>();
  for (const { prefix, routes } of groups) {
    for (const r of routes) {
      const key = routeKey(r.method, prefix, r.path);
      if (keys.has(key)) {
        throw new Error(`${r.method.toUpperCase()} ${prefix}${r.path} is declared twice`);
      }
      if (operationIds.has(r.operationId)) {
        throw new Error(`operationId "${r.operationId}" is used twice`);
      }
      keys.add(key);
      operationIds.add(r.operationId);
    }
  }
}
