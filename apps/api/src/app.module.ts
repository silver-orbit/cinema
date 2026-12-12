import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { RedisClient } from '@repo/backend/redis';
import type { Logger } from 'pino';
import { AccessTokenService, createAuthenticate } from '@/common/auth';
import { checkRouteGroups } from '@/common/http';
import type { ConfigService } from '@/config';
import {
  createAuthModule,
  OtpService,
  RedisOtpStore,
  SignInMethodsReader,
  type AuthMailer,
  type AuthModuleOptions,
  type AuthOtp,
} from '@/modules/auth';
import { NotificationClient } from '@/modules/notification';
import { createUsersModule, type EmailChangeMailer, type EmailChangeOtp } from '@/modules/users';

export type RouteGroupsDeps = {
  db: Db;
  accessTokens: AccessTokenService;
  otp: AuthOtp & EmailChangeOtp;
  mailer: AuthMailer & EmailChangeMailer;
  authOptions: Omit<AuthModuleOptions, 'otp' | 'mailer'>;
};

export function createRouteGroups({ db, accessTokens, otp, mailer, authOptions }: RouteGroupsDeps) {
  // The reader needs only the database, so creating it first avoids a users ↔ auth cycle.
  const signInMethods = new SignInMethodsReader(db);
  const users = createUsersModule(db, { signInMethods, otp, mailer });
  const auth = createAuthModule(db, users.repository, accessTokens, {
    ...authOptions,
    otp,
    mailer,
  });
  const routeGroups = [users.adminRoutes, users.meRoutes, auth.meRoutes, auth.routes];
  checkRouteGroups(routeGroups);
  return routeGroups;
}

export function createAppModule(
  config: ConfigService,
  db: Db,
  redis: RedisClient,
  logger: Logger,
  rateLimitStore?: RateLimitStore,
) {
  const accessTokens = new AccessTokenService(config.auth.jwt);
  const otp = new OtpService(new RedisOtpStore(redis), config.auth.otp);
  const notification = new NotificationClient(config.notification, logger);
  return {
    routeGroups: createRouteGroups({
      db,
      accessTokens,
      otp,
      mailer: notification,
      authOptions: {
        allowedOrigins: config.app.corsOrigins,
        googleClientId: config.auth.google.clientId,
        rateLimitStore,
      },
    }),
    authenticate: createAuthenticate(accessTokens),
  };
}
