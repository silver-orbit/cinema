import type { Db } from '@repo/backend/database';
import type { RouteGroup } from '@/common/http';
import { MeController } from './http/me.controller';
import { meRoutes } from './http/me.routes';
import { UsersController } from './http/users.controller';
import { UsersRepository } from './model/users.repository';
import { usersRoutes } from './http/users.routes';
import { ProfileService } from './services/profile.service';
import { UsersService } from './services/users.service';

export type UsersModule = {
  routes: RouteGroup;
  /** `/me`: the signed-in user's own profile. */
  meRoutes: RouteGroup;
  repository: UsersRepository;
};

export function createUsersModule(db: Db): UsersModule {
  const repository = new UsersRepository(db);
  const controller = new UsersController(new UsersService(repository));
  const me = new MeController(new ProfileService(repository));

  return { routes: usersRoutes(controller), meRoutes: meRoutes(me), repository };
}
