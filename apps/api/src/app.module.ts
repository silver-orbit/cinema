import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { AccessTokenService, createAuthenticate } from '@/common/auth';
import { checkRouteGroups } from '@/common/http';
import type { ConfigService } from '@/config';
import { createAuthModule, SignInMethodsReader, type AuthModuleOptions } from '@/modules/auth';
import { createUsersModule } from '@/modules/users';

export function createRouteGroups(
  db: Db,
  accessTokens: AccessTokenService,
  authOptions: AuthModuleOptions,
) {
  // The reader needs only the database, so creating it first avoids a users ↔ auth cycle.
  const signInMethods = new SignInMethodsReader(db);
  const users = createUsersModule(db, signInMethods);
  const auth = createAuthModule(db, users.repository, accessTokens, authOptions);
  const routeGroups = [users.adminRoutes, users.meRoutes, auth.meRoutes, auth.routes];
  checkRouteGroups(routeGroups);
  return routeGroups;
}

export function createAppModule(config: ConfigService, db: Db, rateLimitStore?: RateLimitStore) {
  const accessTokens = new AccessTokenService(config.auth.jwt);
  return {
    routeGroups: createRouteGroups(db, accessTokens, {
      allowedOrigins: config.app.corsOrigins,
      googleClientId: config.auth.google.clientId,
      rateLimitStore,
    }),
    authenticate: createAuthenticate(accessTokens),
  };
}
