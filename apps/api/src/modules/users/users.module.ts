import type { Db } from '@repo/backend/database';
import type { RouteGroup } from '@/common/http';
import { UsersController } from './http/users.controller';
import { UsersRepository } from './model/users.repository';
import { usersRoutes } from './http/users.routes';
import { UsersService } from './services/users.service';

export type UsersModule = {
  routes: RouteGroup;
  repository: UsersRepository;
};

export function createUsersModule(db: Db): UsersModule {
  const repository = new UsersRepository(db);
  const controller = new UsersController(new UsersService(repository));

  return { routes: usersRoutes(controller), repository };
}
