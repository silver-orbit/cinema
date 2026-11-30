import { Router } from 'express';
import { authenticate } from '@/common/middlewares/authenticate';
import type { Db } from '@repo/backend/database';
import { createUsersController } from './users.controller';
import { createUsersRepository } from './users.repository';
import { createUsersService } from './users.service';

export function createUsersRouter(db: Db) {
  const controller = createUsersController(createUsersService(createUsersRepository(db)));
  const router = Router();

  // Admin only once authorization exists (Sprint 1).
  router.use(authenticate);
  router.get('/', controller.list);
  router.get('/:id', controller.get);

  return router;
}
