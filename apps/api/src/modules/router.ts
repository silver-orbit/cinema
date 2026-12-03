import { Router } from 'express';
import type { Db } from '@repo/backend/database';
import { createUsersRouter } from './users';

export function createApiRouter(db: Db) {
  const router = Router();

  router.use('/users', createUsersRouter(db));

  return router;
}
