import { readBearerToken, UnauthorizedException } from '@repo/backend';
import type { RequestHandler } from 'express';
import type { AuthContext } from './auth-context';

export type AccessTokenVerifier = {
  /** Null for any invalid token. */
  verify(token: string): Promise<AuthContext | null>;
};

/** Not checked against the DB: a token outlives its revoked session by up to 15 minutes. */
export function createAuthenticate(tokens: AccessTokenVerifier): RequestHandler {
  return async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');

    const token = readBearerToken(req);
    const auth = token ? await tokens.verify(token) : null;
    if (!auth) {
      res.setHeader('WWW-Authenticate', 'Bearer');
      return next(new UnauthorizedException());
    }

    req.auth = auth;
    next();
  };
}
