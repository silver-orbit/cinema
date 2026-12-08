import type { User, UsersRepository } from '@/modules/users';

export function createFakeUsersRepository(
  users: readonly User[],
): Pick<UsersRepository, 'list' | 'findById'> {
  return {
    async list({ page, limit }) {
      const offset = (page - 1) * limit;
      return { items: users.slice(offset, offset + limit), page, limit, total: users.length };
    },
    async findById(id) {
      return users.find((user) => user.id === id);
    },
  };
}
