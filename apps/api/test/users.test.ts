import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { listUsersQuerySchema, toUserDto } from '@/modules/users/http/users.dto';
import { UserNotFoundException } from '@/modules/users/users.errors';
import type { User, UsersRepository } from '@/modules/users';
import { UsersService } from '@/modules/users/services/users.service';
import { useTestDb } from './database';
import { bearer, createTestApp } from './helpers';

const date = new Date('2026-12-01T00:00:00.000Z');
const user: User = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'an@example.com',
  fullName: 'An',
  dateOfBirth: '2000-02-29',
  emailVerifiedAt: date,
  phone: null,
  role: 'customer',
  status: 'active',
  createdAt: date,
  updatedAt: date,
};

describe('users routes', () => {
  const app = createTestApp();

  it('require authentication', async () => {
    const res = await request(app).get('/api/v1/users');

    expect(res.status).toBe(401);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
  });

  it('are for admins only', async () => {
    const res = await request(app)
      .get('/api/v1/users')
      .set('authorization', await bearer('manager'));

    expect(res.status).toBe(403);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('validate the query before reaching the database', async () => {
    const res = await request(app)
      .get('/api/v1/users?sort=passwordHash:asc')
      .set('authorization', await bearer('admin'));

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION');
  });
});

describe('users with a database', () => {
  const ctx = useTestDb();
  const emails = (res: request.Response) =>
    (res.body as { data: { email: string }[] }).data.map((u) => u.email);

  it('lists users for an admin, newest first, without secrets', async () => {
    await ctx.db('users').insert([
      { email: 'old@example.com', full_name: 'Old', created_at: '2026-01-01T00:00:00Z' },
      { email: 'new@example.com', full_name: 'New', date_of_birth: '1999-12-31' },
    ]);

    const res = await request(createTestApp({ db: ctx.db }))
      .get('/api/v1/users')
      .set('authorization', await bearer('admin'));

    expect(res.status).toBe(200);
    expect(res.body.meta).toMatchObject({ total: 2, page: 1, limit: 20 });
    expect(emails(res)).toEqual(['new@example.com', 'old@example.com']);
    expect(res.body.data[0]).toMatchObject({
      dateOfBirth: '1999-12-31',
      emailVerified: false,
    });
    expect(JSON.stringify(res.body)).not.toMatch(/hash|secret/i);
  });

  it('returns an individual user with a date-only birthday', async () => {
    await ctx.db('users').insert({
      id: user.id,
      email: user.email,
      full_name: user.fullName,
      date_of_birth: user.dateOfBirth,
    });

    const res = await request(createTestApp({ db: ctx.db }))
      .get(`/api/v1/users/${user.id}`)
      .set('authorization', await bearer('admin'));

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data).toMatchObject({ id: user.id, dateOfBirth: user.dateOfBirth });
    expect(res.body.data).not.toHaveProperty('cinemaId');
  });

  it('breaks ties by id, so pages neither skip nor repeat rows', async () => {
    const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    await ctx.db('users').insert(
      [3, 1, 4, 2].map((n) => ({
        id: id(n),
        email: `u${n}@example.com`,
        full_name: `U${n}`,
        created_at: '2026-01-01T00:00:00Z',
      })),
    );
    const app = createTestApp({ db: ctx.db });
    const page = async (n: number) => {
      const res = await request(app)
        .get(`/api/v1/users?limit=2&page=${n}`)
        .set('authorization', await bearer('admin'));
      return (res.body as { data: { id: string }[] }).data.map((u) => u.id);
    };

    expect(await page(1)).toEqual([id(1), id(2)]);
    expect(await page(2)).toEqual([id(3), id(4)]);
  });

  it('matches % and _ literally in q', async () => {
    await ctx.db('users').insert([
      { email: 'a_b@example.com', full_name: 'Under' },
      { email: 'axb@example.com', full_name: 'Other' },
    ]);

    const res = await request(createTestApp({ db: ctx.db }))
      .get('/api/v1/users?q=a_b')
      .set('authorization', await bearer('admin'));

    expect(emails(res)).toEqual(['a_b@example.com']);
  });

  it('returns 404 USER.NOT_FOUND for an unknown id', async () => {
    const res = await request(createTestApp({ db: ctx.db }))
      .get('/api/v1/users/00000000-0000-4000-8000-000000000099')
      .set('authorization', await bearer('admin'));

    expect(res.status).toBe(404);
    expect(res.body.code).toBe('USER.NOT_FOUND');
  });
});

describe('UsersService', () => {
  // Only the methods the service calls.
  const repository = {
    list: async ({ page, limit }: { page: number; limit: number }) => ({
      items: [user],
      page,
      limit,
      total: 1,
    }),
    findById: async (id: string) => (id === user.id ? user : undefined),
  } as unknown as UsersRepository;
  const service = new UsersService(repository);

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

describe('toUserDto', () => {
  it('turns dates into ISO strings and hides when the email was verified', () => {
    expect(toUserDto(user)).toEqual({
      id: user.id,
      email: 'an@example.com',
      emailVerified: true,
      fullName: 'An',
      phone: null,
      dateOfBirth: '2000-02-29',
      role: 'customer',
      status: 'active',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    });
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

  it('rejects unknown roles, statuses, sort fields and NUL characters', () => {
    expect(listUsersQuerySchema.safeParse({ role: 'root' }).success).toBe(false);
    expect(listUsersQuerySchema.safeParse({ status: 'locked' }).success).toBe(false);
    expect(listUsersQuerySchema.safeParse({ sort: 'passwordHash:asc' }).success).toBe(false);
    expect(listUsersQuerySchema.safeParse({ q: 'a\0b' }).success).toBe(false);
  });
});
