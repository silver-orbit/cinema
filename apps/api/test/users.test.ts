import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { UserNotFoundException } from '@/modules/users/users.errors';
import type { UsersRepository } from '@/modules/users/users.repository';
import { listUsersQuerySchema, type User } from '@/modules/users/users.schemas';
import { createUsersService } from '@/modules/users/users.service';
import { createTestApp } from './helpers';

const user: User = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'an@example.com',
  fullName: 'An',
  phone: null,
  role: 'customer',
  status: 'active',
  emailVerified: true,
  createdAt: '2026-11-29T00:00:00.000Z',
  updatedAt: '2026-11-29T00:00:00.000Z',
};

const repository: UsersRepository = {
  list: async (query) => ({ items: [user], page: query.page, limit: query.limit, total: 1 }),
  findById: async (id) => (id === user.id ? user : undefined),
};

describe('users routes', () => {
  it('require authentication', async () => {
    const res = await request(createTestApp()).get('/api/v1/users');

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
  });
});

describe('users service', () => {
  const service = createUsersService(repository);

  it('returns a page', async () => {
    const page = await service.list(listUsersQuerySchema.parse({ limit: '10' }));

    expect(page).toMatchObject({ items: [user], page: 1, limit: 10, total: 1 });
  });

  it('throws UserNotFoundException for unknown ids', async () => {
    await expect(service.get('00000000-0000-4000-8000-000000000002')).rejects.toBeInstanceOf(
      UserNotFoundException,
    );
  });
});

describe('listUsersQuerySchema', () => {
  it('applies defaults', () => {
    expect(listUsersQuerySchema.parse({})).toMatchObject({
      page: 1,
      limit: 20,
      sort: ['createdAt:desc'],
    });
  });

  it('rejects unknown roles and sort fields', () => {
    expect(listUsersQuerySchema.safeParse({ role: 'root' }).success).toBe(false);
    expect(listUsersQuerySchema.safeParse({ sort: 'passwordHash:asc' }).success).toBe(false);
  });
});
