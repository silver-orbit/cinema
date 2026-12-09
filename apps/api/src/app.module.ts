import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { Logger } from 'pino';
import { AccessTokenService, createAuthenticate } from '@/common/auth';
import { checkRouteGroups } from '@/common/http';
import { MailerService, type Mailer } from '@/common/mail';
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

export type AppModuleOptions = {
  rateLimitStore?: RateLimitStore;
  mailer?: Mailer;
};

export function createAppModule(
  config: ConfigService,
  db: Db,
  logger: Logger,
  options: AppModuleOptions = {},
) {
  const accessTokens = new AccessTokenService(config.auth.jwt);
  // Ready for the OTP flows (#45, #46, #48); tests inject a fake through `options.mailer`.
  const mailer = options.mailer ?? new MailerService(config.notification, logger);
  return {
    routeGroups: createRouteGroups(
      db,
      accessTokens,
      config.app.corsOrigins,
      options.rateLimitStore,
    ),
    authenticate: createAuthenticate(accessTokens),
    mailer,
  };
}
