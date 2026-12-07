import { ForbiddenException } from '@repo/backend';
import type { RequestHandler } from 'express';

/** CSRF guard for cookie-only endpoints: browsers always send `Origin` on a cross-site POST. */
export function requireAllowedOrigin(origins: readonly string[]): RequestHandler {
  const allowed = new Set(origins);

  return (req, _res, next) => {
    const origin = req.headers.origin;
    if (origin && origin !== 'null' && origin !== '*' && allowed.has(origin)) return next();
    next(new ForbiddenException({ message: 'Origin not allowed' }));
  };
}
