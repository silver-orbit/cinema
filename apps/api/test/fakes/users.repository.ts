import type { User, UsersRepository } from '@/modules/users';

export function createFakeUsersRepository(
  initial: readonly User[],
): Pick<UsersRepository, 'list' | 'findById' | 'updateProfile'> {
  const users = initial.map((user) => ({ ...user }));

  return {
    async list({ page, limit }) {
      const offset = (page - 1) * limit;
      return { items: users.slice(offset, offset + limit), page, limit, total: users.length };
    },
    async findById(id) {
      return users.find((user) => user.id === id);
    },
    async updateProfile(id, params) {
      const user = users.find((u) => u.id === id);
      if (!user) return undefined;
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined) Object.assign(user, { [key]: value });
      }
      user.updatedAt = new Date();
      return { ...user };
    },
  };
}
