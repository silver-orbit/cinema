import { randomUUID } from 'node:crypto';

type UserRow = {
  id: string;
  email: string;
  full_name: string;
};

export function makeUser(overrides: Partial<UserRow> = {}): UserRow {
  const id = randomUUID();
  return { id, email: `user-${id}@example.com`, full_name: 'Test User', ...overrides };
}
