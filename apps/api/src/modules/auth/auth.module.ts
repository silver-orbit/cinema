import type { AccessTokenService } from '@/common/auth';
import type { RouteGroup } from '@/common/http';
import type { OtpConfig } from '@/config';
import type { PasswordCredentials, SignInMethods, UserSessions } from '@/modules/users';
import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { RedisClient } from '@repo/backend/redis';
import type { RequestHandler } from 'express';
import { AuthPasswordController } from './http/auth-password.controller';
import { authPasswordRoutes } from './http/auth-password.routes';
import { AuthRegistrationController } from './http/auth-registration.controller';
import { authRegistrationRoutes } from './http/auth-registration.routes';
import { AuthController } from './http/auth.controller';
import { authRoutes } from './http/auth.routes';
import { checkAccess } from './http/check-access';
import { MeSessionsController } from './http/me-sessions.controller';
import { meSessionsRoutes } from './http/me-sessions.routes';
import { AuthRepository } from './model/auth.repository';
import { RedisOtpStore } from './model/redis-otp.store';
import { SignInMethodsReader } from './model/sign-in-methods.reader';
import type { AuthUsers } from './services/auth.ports';
import { AuthService } from './services/auth.service';
import { hasCurrentAccess, type AccessScopes } from './services/check-access';
import { GoogleIdTokenVerifier } from './services/google-id-token.verifier';
import { GoogleSignInService } from './services/google-sign-in.service';
import { OtpService } from './services/otp.service';
import { PasswordService } from './services/password.service';
import {
  RegistrationService,
  type AuthMailer,
  type AuthOtp,
} from './services/registration.service';
import { SessionsService } from './services/sessions.service';

export type AuthModuleDeps = {
  users: AuthUsers;
  scopes: AccessScopes;
  accessTokens: AccessTokenService;
  allowedOrigins: readonly string[];
  googleClientId?: string;
  rateLimitStore?: RateLimitStore;
  mailer: AuthMailer;
};

export type AuthModule = {
  routes: RouteGroup[];
  sessions: UserSessions;
  passwords: PasswordCredentials;
  checkAccess: RequestHandler;
};

export type AuthModuleFactory = {
  signInMethods: SignInMethods;
  wire(deps: AuthModuleDeps): AuthModule;
};

export function createAuthModule(db: Db, otp: AuthOtp): AuthModuleFactory {
  const repository = new AuthRepository(db);
  const signInMethods: SignInMethods = new SignInMethodsReader(db);
  const clock = () => new Date();
  return {
    signInMethods,
    wire({
      users,
      scopes,
      accessTokens,
      allowedOrigins,
      googleClientId,
      rateLimitStore,
      mailer,
    }: AuthModuleDeps): AuthModule {
      const auth = new AuthService(db, users, repository, accessTokens, clock);
      const google = new GoogleSignInService(
        db,
        users,
        repository,
        auth,
        new GoogleIdTokenVerifier(googleClientId),
        clock,
      );
      const password = new PasswordService(db, users, repository, auth, otp, mailer, clock);
      const registration = new RegistrationService(db, users, repository, auth, otp, mailer, clock);
      const sessions = new SessionsService(db, users, repository, clock);
      return {
        routes: [
          authRegistrationRoutes(new AuthRegistrationController(registration), rateLimitStore),
          authRoutes(new AuthController(auth, google), allowedOrigins, rateLimitStore),
          authPasswordRoutes(new AuthPasswordController(password), rateLimitStore),
          meSessionsRoutes(new MeSessionsController(sessions)),
        ],
        sessions: auth,
        passwords: password,
        checkAccess: checkAccess((ctx) => hasCurrentAccess(ctx, scopes, repository, clock)),
      };
    },
  };
}

export function createAuthOtp(redis: RedisClient, config: OtpConfig): AuthOtp {
  return new OtpService(new RedisOtpStore(redis), config);
}
