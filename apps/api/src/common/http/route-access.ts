import type { Permission } from '@repo/contracts';
import { UnauthorizedException } from '@repo/backend';
import type { Request, RequestHandler } from 'express';
import { authorize, type AuthContext } from '@/common/auth';

/** `optional`: guests too, but a sent token must be valid. */
export const AUTH_MODES = ['public', 'optional', 'authenticated'] as const;
export type AuthMode = (typeof AUTH_MODES)[number];

/** An auth mode, or a permission (which implies `authenticated`). */
export type RouteAccess = AuthMode | Permission;

export type AccessPolicy = Readonly<{ mode: AuthMode; permission?: Permission }>;

type AuthByMode = {
  public: undefined;
  optional: AuthContext | undefined;
  authenticated: AuthContext;
};

/** `auth` as the handler of a route with this access receives it. */
export type AuthFor<A extends RouteAccess> = AuthByMode[A extends AuthMode ? A : 'authenticated'];

export function resolveAccess(access: RouteAccess): AccessPolicy {
  switch (access) {
    case 'public':
    case 'optional':
    case 'authenticated':
      return { mode: access };
    default:
      return { mode: 'authenticated', permission: access };
  }
}

export function accessMiddlewares(
  policy: AccessPolicy,
  authenticate: RequestHandler,
): RequestHandler[] {
  switch (policy.mode) {
    case 'public':
      return [];
    case 'optional':
      return [
        (req, res, next) =>
          req.headers.authorization !== undefined ? authenticate(req, res, next) : next(),
      ];
    case 'authenticated':
      return policy.permission ? [authenticate, authorize(policy.permission)] : [authenticate];
  }
}

/** Runs after `accessMiddlewares`, so `authenticated` always finds `req.auth`. */
export function readAuth(policy: AccessPolicy, req: Request): AuthContext | undefined {
  if (policy.mode === 'public') return undefined;
  if (policy.mode === 'authenticated' && !req.auth) throw new UnauthorizedException();
  return req.auth;
}
