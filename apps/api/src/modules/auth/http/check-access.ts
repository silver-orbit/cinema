import { UnauthorizedException } from '@repo/backend';
import type { RequestHandler } from 'express';
import type { AuthContext } from '@/common/auth';

export function checkAccess(isCurrent: (auth: AuthContext) => Promise<boolean>): RequestHandler {
  return async (req, res, next) => {
    if (!req.auth || !(await isCurrent(req.auth))) {
      res.setHeader('WWW-Authenticate', 'Bearer');
      throw new UnauthorizedException();
    }
    next();
  };
}
