import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { AccessTokenService, createAuthenticate } from '@/common/auth';
import { checkRouteGroups } from '@/common/http';
import type { ConfigService } from '@/config';
import { createAuthModule, SignInMethodsReader } from '@/modules/auth';
import { createUsersModule } from '@/modules/users';

export function createRouteGroups(
  db: Db,
  accessTokens: AccessTokenService,
  allowedOrigins: readonly string[],
  rateLimitStore?: RateLimitStore,
) {
  // The reader needs only the database, so creating it first avoids a users ↔ auth cycle.
  const signInMethods = new SignInMethodsReader(db);
  const users = createUsersModule(db, signInMethods);
  const auth = createAuthModule(db, users.repository, accessTokens, allowedOrigins, rateLimitStore);
  const routeGroups = [users.adminRoutes, users.meRoutes, auth.routes];
  checkRouteGroups(routeGroups);
  return routeGroups;
}

export function createAppModule(config: ConfigService, db: Db, rateLimitStore?: RateLimitStore) {
  const accessTokens = new AccessTokenService(config.auth.jwt);
  return {
    routeGroups: createRouteGroups(db, accessTokens, config.app.corsOrigins, rateLimitStore),
    authenticate: createAuthenticate(accessTokens),
  };
}
