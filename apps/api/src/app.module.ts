import type { Db } from '@repo/backend/database';
import { AccessTokenService, createAuthenticate } from '@/common/auth';
import { checkRouteGroups } from '@/common/http';
import type { ConfigService } from '@/config';
import { createUsersModule } from '@/modules/users';

export function createRouteGroups(db: Db) {
  const routeGroups = [createUsersModule(db).routes];
  checkRouteGroups(routeGroups);
  return routeGroups;
}

export function createAppModule(config: ConfigService, db: Db) {
  return {
    routeGroups: createRouteGroups(db),
    authenticate: createAuthenticate(new AccessTokenService(config.auth.jwt)),
  };
}
