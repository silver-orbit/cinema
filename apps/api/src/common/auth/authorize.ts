import { can, type Permission } from '@repo/contracts';
import { ForbiddenException, UnauthorizedException } from '@repo/backend';
import type { RequestHandler } from 'express';

/** Runs after `authenticate`. */
export function authorize(permission: Permission): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) return next(new UnauthorizedException());
    if (!can(req.auth.role, permission)) return next(new ForbiddenException());
    next();
  };
}
