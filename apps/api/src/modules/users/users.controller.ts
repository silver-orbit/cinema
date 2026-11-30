import type { Request, Response } from 'express';
import { idParamsSchema } from '@/common/requests';
import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { UsersService } from './users.service';
import { listUsersQuerySchema } from './users.schemas';

export function createUsersController(service: UsersService) {
  return {
    async list(req: Request, res: Response) {
      const query = listUsersQuerySchema.parse(req.query);
      const page = await service.list(query);
      res.json(PaginatedResponse.of(page));
    },

    async get(req: Request, res: Response) {
      const { id } = idParamsSchema.parse(req.params);
      const user = await service.get(id);
      res.json(SuccessResponse.of(user));
    },
  };
}
