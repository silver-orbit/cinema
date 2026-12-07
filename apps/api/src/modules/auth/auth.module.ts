import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { AccessTokenService } from '@/common/auth';
import type { RouteGroup } from '@/common/http';
import type { UsersRepository } from '@/modules/users';
import { AuthController } from './http/auth.controller';
import { authRoutes } from './http/auth.routes';
import { AuthRepository } from './model/auth.repository';
import { AuthService } from './services/auth.service';

export type AuthModule = {
  routes: RouteGroup;
  auth: AuthService;
};

export function createAuthModule(
  db: Db,
  users: UsersRepository,
  accessTokens: AccessTokenService,
  allowedOrigins: readonly string[],
  rateLimitStore?: RateLimitStore,
): AuthModule {
  const auth = new AuthService(db, users, new AuthRepository(db), accessTokens);
  return { routes: authRoutes(new AuthController(auth), allowedOrigins, rateLimitStore), auth };
}
