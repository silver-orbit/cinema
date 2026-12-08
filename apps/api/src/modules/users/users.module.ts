import type { Db } from '@repo/backend/database';
import type { RouteGroup } from '@/common/http';
import { AdminUsersController } from './http/admin-users.controller';
import { adminUsersRoutes } from './http/admin-users.routes';
import { MeController } from './http/me.controller';
import { meRoutes } from './http/me.routes';
import { UsersRepository } from './model/users.repository';
import { ProfileService } from './services/profile.service';
import type { SignInMethods } from './services/sign-in-methods';
import { UsersService } from './services/users.service';

export type UsersModule = {
  /** `/users`: admins manage other people's accounts. */
  adminRoutes: RouteGroup;
  /** `/me`: the signed-in user's own profile. */
  meRoutes: RouteGroup;
  repository: UsersRepository;
};

/** `signInMethods` comes from the auth module, which owns `auth_identities`. */
export function createUsersModule(db: Db, signInMethods: SignInMethods): UsersModule {
  const repository = new UsersRepository(db);
  const admin = new AdminUsersController(new UsersService(repository));
  const me = new MeController(new ProfileService(repository, signInMethods));

  return { adminRoutes: adminUsersRoutes(admin), meRoutes: meRoutes(me), repository };
}
