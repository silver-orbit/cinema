import { Router, type RequestHandler } from 'express';
import { accessMiddlewares } from './route-access';
import type { RouteGroup } from './route-groups';

/** Per route: before → authenticate → authorize → check session → rate limit → parse → handler. */
export function mountRoutes(
  group: RouteGroup,
  authenticate: RequestHandler,
  checkAccess: RequestHandler,
): Router {
  const router = Router();
  for (const route of group.routes) {
    router[route.method](
      route.path,
      ...(route.before ?? []),
      ...accessMiddlewares(route.access, authenticate),
      ...(route.access.permission ? [checkAccess] : []),
      ...(route.checkSessionIfPresent ? [checkSignedIn(checkAccess)] : []),
      ...(route.rateLimit ?? []),
      async (req, res) => {
        const result = await route.run(req, res);
        if (route.stream) return;
        if (!route.response) {
          res.status(route.status ?? 204).end();
          return;
        }
        res.status(route.status ?? 200).json(result);
      },
    );
  }
  return router;
}

function checkSignedIn(checkAccess: RequestHandler): RequestHandler {
  return (req, res, next) => (req.auth ? checkAccess(req, res, next) : next());
}
