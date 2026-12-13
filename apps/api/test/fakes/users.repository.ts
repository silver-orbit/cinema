import type { User, UsersRepository } from '@/modules/users';

export function createFakeUsersRepository(
  initial: readonly User[],
): Pick<
  UsersRepository,
  | 'with'
  | 'list'
  | 'findById'
  | 'findByEmail'
  | 'lockById'
  | 'updateProfile'
  | 'updateEmail'
  | 'markEmailVerified'
> {
  const users = initial.map((user) => ({ ...user }));

  const repo: Pick<
    UsersRepository,
    | 'with'
    | 'list'
    | 'findById'
    | 'findByEmail'
    | 'lockById'
    | 'updateProfile'
    | 'updateEmail'
    | 'markEmailVerified'
  > = {
    with() {
      return repo as unknown as UsersRepository;
    },
    async list({ page, limit }) {
      const offset = (page - 1) * limit;
      return { items: users.slice(offset, offset + limit), page, limit, total: users.length };
    },
    async findById(id) {
      return users.find((user) => user.id === id);
    },
    async findByEmail(email) {
      return users.find((user) => user.email === email);
    },
    async lockById(id) {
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
    async updateEmail(id, email) {
      const user = users.find((u) => u.id === id);
      if (!user) return undefined;
      user.email = email;
      user.updatedAt = new Date();
      return { ...user };
    },
    async markEmailVerified(id, at) {
      const user = users.find((u) => u.id === id);
      if (!user) return;
      user.emailVerifiedAt = at;
      user.updatedAt = at;
    },
  };

  return repo;
}
