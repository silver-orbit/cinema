import { createErrorHandler, createHttpLogger, createLogger, notFoundHandler } from '@repo/backend';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { AccessTokenService, createAuthenticate } from '@/common/auth';
import { MODULE_ERROR_HTTP_STATUS } from '@/common/errors';
import { mountRoutes } from '@/common/http';
import { API_PREFIX, SERVICE_NAME } from '@/config';
import type { UsersRepository } from '@/modules/users';
import { UsersController } from '@/modules/users/http/users.controller';
import { listUsersQuerySchema } from '@/modules/users/http/users.dto';
import { usersRoutes } from '@/modules/users/http/users.routes';
import { UsersService } from '@/modules/users/services/users.service';
import { UserNotFoundException } from '@/modules/users/users.errors';
import { createFakeUsersRepository } from './fakes/users.repository';
import { makeUser } from './factories/users';
import { bearer, testConfig, testEnv } from './helpers';

const user = makeUser();
const unknownId = '00000000-0000-4000-8000-000000000099';
const repository = createFakeUsersRepository([user]);
// The service only uses the fake's list and findById methods.
const service = new UsersService(repository as unknown as UsersRepository);

function createUsersTestApp(users: UsersService) {
  const app = express();
  const tokens = new AccessTokenService(testConfig().auth.jwt);
  const routes = usersRoutes(new UsersController(users));
  app.use(createHttpLogger(createLogger(testEnv(), SERVICE_NAME)));
  app.use(`${API_PREFIX}${routes.prefix}`, mountRoutes(routes, createAuthenticate(tokens)));
  app.use(notFoundHandler);
  app.use(createErrorHandler(MODULE_ERROR_HTTP_STATUS));
  return app;
}

describe('UsersService with an in-memory repository', () => {
  it('returns a page of users', async () => {
    const query = listUsersQuerySchema.parse({ limit: '10' });

    await expect(service.list(query)).resolves.toEqual({
      items: [user],
      page: 1,
      limit: 10,
      total: 1,
    });
  });

  it('throws UserNotFoundException for an unknown id', async () => {
    await expect(service.get(unknownId)).rejects.toBeInstanceOf(UserNotFoundException);
  });
});

describe('users routes with an in-memory repository', () => {
  const app = createUsersTestApp(service);

  it('returns a page for an admin', async () => {
    const response = await request(app)
      .get(`${API_PREFIX}/users?limit=10`)
      .set('Authorization', await bearer('admin'));

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      success: true,
      data: [{ id: user.id, email: user.email, emailVerified: true }],
      meta: { page: 1, limit: 10, total: 1 },
    });
  });

  it('maps a missing user to a 404 response', async () => {
    const response = await request(app)
      .get(`${API_PREFIX}/users/${unknownId}`)
      .set('Authorization', await bearer('admin'));

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ success: false, code: 'USER.NOT_FOUND' });
  });
});
