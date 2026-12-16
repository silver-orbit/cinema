import { randomUUID } from 'node:crypto';
import type { User } from '@/modules/users';

type UserRow = {
  id: string;
  email: string;
  full_name: string;
};

export function makeUserRow(overrides: Partial<UserRow> = {}): UserRow {
  const id = randomUUID();
  return { id, email: `user-${id}@example.com`, full_name: 'Test User', ...overrides };
}

export function makeUser(overrides: Partial<User> = {}): User {
  const row = makeUserRow();
  const now = new Date('2026-12-01T00:00:00.000Z');
  return {
    id: row.id,
    email: row.email,
    emailVerifiedAt: now,
    fullName: row.full_name,
    phone: null,
    dateOfBirth: null,
    role: 'customer',
    cinemaId: null,
    status: 'active',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}
