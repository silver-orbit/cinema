import type { RequestHandler } from 'express';
import { UnauthorizedException } from '@repo/backend';

/**
 * Placeholder until JWT verification lands in Sprint 1 (auth module).
 * Rejects every request so protected routes never leak data in the meantime.
 */
export const authenticate: RequestHandler = (_req, _res, next) => {
  next(new UnauthorizedException({ message: 'Authentication is not available yet' }));
};
