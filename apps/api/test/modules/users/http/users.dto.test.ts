import { describe, expect, it } from 'vitest';
import {
  banUserBodySchema,
  changeUserRoleBodySchema,
  createUserBodySchema,
  listUsersQuerySchema,
  toUserAdminDto,
  updateUserBodySchema,
} from '@/modules/users/http/users.dto';
import { makeUser } from '@test/support/factories/users';

const user = makeUser({
  email: 'an@example.com',
  fullName: 'An',
  dateOfBirth: '2000-02-29',
});

describe('toUserAdminDto', () => {
  it('turns dates into ISO strings and hides when the email was verified', () => {
    expect(toUserAdminDto({ ...user, providers: ['google', 'password'] })).toEqual({
      id: user.id,
      email: 'an@example.com',
      fullName: 'An',
      phone: null,
      dateOfBirth: '2000-02-29',
      role: 'customer',
      cinemaId: null,
      status: 'active',
      emailVerified: true,
      hasPassword: true,
      providers: ['google', 'password'],
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    });
  });
});

describe('toUserAdminDto providers', () => {
  it.each([
    [['google'] as const, false],
    [[] as const, false],
    [['password'] as const, true],
  ])('%j has password: %s', (providers, hasPassword) => {
    expect(toUserAdminDto({ ...user, providers: [...providers] })).toMatchObject({
      providers,
      hasPassword,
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
    expect(listUsersQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
  });

  it('reads emailVerified as a boolean, and only true or false', () => {
    expect(listUsersQuerySchema.parse({ emailVerified: 'true' }).emailVerified).toBe(true);
    expect(listUsersQuerySchema.parse({ emailVerified: 'false' }).emailVerified).toBe(false);
    expect(listUsersQuerySchema.parse({}).emailVerified).toBeUndefined();
    expect(listUsersQuerySchema.safeParse({ emailVerified: 'yes' }).success).toBe(false);
  });
});

describe('updateUserBodySchema', () => {
  it('lowercases the email and keeps only known fields', () => {
    expect(
      updateUserBodySchema.parse({ email: ' An@Example.com ', phone: null, role: 'admin' }),
    ).toEqual({ email: 'an@example.com', phone: null });
  });

  it('rejects an empty body, a bad email and the same bad values as PATCH /me', () => {
    for (const body of [
      {},
      { role: 'admin' },
      { email: 'not-an-email' },
      { email: null },
      { fullName: ' ' },
      { phone: '123' },
      { dateOfBirth: '1899-12-31' },
    ]) {
      expect(updateUserBodySchema.safeParse(body).success).toBe(false);
    }
  });
});

describe('changeUserRoleBodySchema', () => {
  it('accepts known roles only', () => {
    expect(changeUserRoleBodySchema.safeParse({ role: 'manager' }).success).toBe(true);
    expect(changeUserRoleBodySchema.safeParse({ role: 'root' }).success).toBe(false);
    expect(changeUserRoleBodySchema.safeParse({}).success).toBe(false);
  });
});

describe('banUserBodySchema', () => {
  it('accepts no body, an empty body and a blank reason as no reason', () => {
    for (const body of [undefined, {}, { reason: '  ' }]) {
      expect(banUserBodySchema.parse(body)?.reason).toBeUndefined();
    }
  });

  it('trims the reason and limits it to 500 characters', () => {
    expect(banUserBodySchema.parse({ reason: ' Spam ' })).toEqual({ reason: 'Spam' });
    expect(banUserBodySchema.safeParse({ reason: 'a'.repeat(500) }).success).toBe(true);
    expect(banUserBodySchema.safeParse({ reason: 'a'.repeat(501) }).success).toBe(false);
  });
});

describe('createUserBodySchema', () => {
  const body = {
    email: 'LeTan@Cinova.vn',
    fullName: 'Le Tan',
    role: 'staff',
    password: 'secret-123',
  };

  it('accepts employee roles and lowercases the email', () => {
    for (const role of ['staff', 'manager', 'admin']) {
      expect(createUserBodySchema.parse({ ...body, role })).toMatchObject({
        email: 'letan@cinova.vn',
        role,
      });
    }
  });

  it('rejects customers and short passwords', () => {
    expect(createUserBodySchema.safeParse({ ...body, role: 'customer' }).success).toBe(false);
    expect(createUserBodySchema.safeParse({ ...body, password: 'short' }).success).toBe(false);
  });
});
