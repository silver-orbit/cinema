import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { AccessTokenService, createAuthenticate } from '@/common/auth';
import { checkRouteGroups } from '@/common/http';
import type { ConfigService } from '@/config';
import { createAuthModule } from '@/modules/auth';
import { createUsersModule } from '@/modules/users';

export function createRouteGroups(
  db: Db,
  accessTokens: AccessTokenService,
  rateLimitStore?: RateLimitStore,
) {
  const users = createUsersModule(db);
  const auth = createAuthModule(db, users.repository, accessTokens, rateLimitStore);
  const routeGroups = [users.routes, auth.routes];
  checkRouteGroups(routeGroups);
  return routeGroups;
}

export function createAppModule(config: ConfigService, db: Db, rateLimitStore?: RateLimitStore) {
  const accessTokens = new AccessTokenService(config.auth.jwt);
  return {
    routeGroups: createRouteGroups(db, accessTokens, rateLimitStore),
    authenticate: createAuthenticate(accessTokens),
  };
}
