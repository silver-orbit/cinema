import type { Env } from './env';

export function createAuthConfig(env: Env) {
  return Object.freeze({
    jwt: Object.freeze({
      /** Changing it invalidates access tokens signed with the previous secret. */
      secret: env.JWT_SECRET,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
    }),
    google: Object.freeze({
      /** OAuth client of the web's Google button; the audience of its ID tokens. */
      clientId: env.GOOGLE_CLIENT_ID,
    }),
  });
}

export type AuthConfig = ReturnType<typeof createAuthConfig>;
export type JwtConfig = AuthConfig['jwt'];
