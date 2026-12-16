import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { AccessTokenService } from '@/common/auth';
import type { RouteGroup } from '@/common/http';
import type { UsersRepository } from '@/modules/users';
import { checkAccess } from './http/check-access';
import { AuthController } from './http/auth.controller';
import { authRoutes } from './http/auth.routes';
import { MeSessionsController } from './http/me-sessions.controller';
import { meSessionsRoutes } from './http/me-sessions.routes';
import { AuthRepository } from './model/auth.repository';
import { hasCurrentAccess, type AccessScopes } from './services/check-access';
import { AuthService } from './services/auth.service';
import { GoogleIdTokenVerifier } from './services/google-id-token.verifier';
import { GoogleSignInService } from './services/google-sign-in.service';
import { PasswordService } from './services/password.service';
import {
  RegistrationService,
  type AuthMailer,
  type AuthOtp,
} from './services/registration.service';
import { SessionsService } from './services/sessions.service';

export type AuthModule = {
  routes: RouteGroup;
  meRoutes: RouteGroup;
  auth: AuthService;
  passwords: PasswordService;
};

export type AuthModuleOptions = {
  allowedOrigins: readonly string[];
  /** Without it, POST /auth/google answers 503. */
  googleClientId?: string;
  rateLimitStore?: RateLimitStore;
  otp: AuthOtp;
  mailer: AuthMailer;
};

export function createCheckAccess(db: Db, users: AccessScopes) {
  const sessions = new AuthRepository(db);
  return checkAccess((auth) => hasCurrentAccess(auth, users, sessions));
}

export function createAuthModule(
  db: Db,
  users: UsersRepository,
  accessTokens: AccessTokenService,
  { allowedOrigins, googleClientId, rateLimitStore, otp, mailer }: AuthModuleOptions,
): AuthModule {
  const repository = new AuthRepository(db);
  const auth = new AuthService(db, users, repository, accessTokens);
  const google = new GoogleSignInService(
    db,
    users,
    repository,
    auth,
    new GoogleIdTokenVerifier(googleClientId),
  );
  const password = new PasswordService(db, users, repository, auth, otp, mailer);
  const registration = new RegistrationService(db, users, repository, auth, otp, mailer);
  const sessions = new SessionsService(db, users, repository);
  return {
    routes: authRoutes(
      new AuthController(auth, google, password, registration),
      allowedOrigins,
      rateLimitStore,
    ),
    meRoutes: meSessionsRoutes(new MeSessionsController(sessions)),
    auth,
    passwords: password,
  };
}
