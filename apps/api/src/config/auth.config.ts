import type { Env } from './env';

export function createAuthConfig(env: Env) {
  return Object.freeze({
    jwt: Object.freeze({
      /** Changing it invalidates access tokens signed with the previous secret. */
      secret: env.JWT_SECRET,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
    }),
  });
}

export type AuthConfig = ReturnType<typeof createAuthConfig>;
export type JwtConfig = AuthConfig['jwt'];
