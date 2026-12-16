import { randomUUID } from 'node:crypto';
import type { User, UsersRepository } from '@/modules/users';

type FakeUsersRepository = Pick<
  UsersRepository,
  | 'with'
  | 'list'
  | 'findById'
  | 'findByEmail'
  | 'lockById'
  | 'lockForAdminWrite'
  | 'createIfEmailFree'
  | 'updateProfile'
  | 'updateEmail'
  | 'updateByAdmin'
  | 'updateRole'
  | 'updateStatus'
  | 'markEmailVerified'
>;

export function createFakeUsersRepository(initial: readonly User[]): FakeUsersRepository {
  const users = initial.map((user) => ({ ...user }));

  /** Keeps the value of `undefined` fields, like the real repository. */
  const update = (id: string, params: Partial<User>) => {
    const user = users.find((u) => u.id === id);
    if (!user) return undefined;
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) Object.assign(user, { [key]: value });
    }
    user.updatedAt = new Date();
    return { ...user };
  };

  const repo: FakeUsersRepository = {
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
      const user = users.find((u) => u.id === id);
      return user && { ...user };
    },
    async lockForAdminWrite(actorId, targetId, includeActiveAdmins = false) {
      return users
        .filter(
          ({ id, role, status }) =>
            id === actorId ||
            id === targetId ||
            (includeActiveAdmins && role === 'admin' && status === 'active'),
        )
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((user) => ({ ...user }));
    },
    async createIfEmailFree(params) {
      if (users.some((user) => user.email === params.email)) return undefined;
      const now = new Date();
      const user: User = {
        ...params,
        cinemaId: params.cinemaId ?? null,
        id: randomUUID(),
        phone: null,
        dateOfBirth: null,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      users.push(user);
      return { ...user };
    },
    async updateProfile(id, params) {
      return update(id, params);
    },
    async updateEmail(id, email) {
      return update(id, { email });
    },
    async updateByAdmin(id, params, at) {
      const changed =
        params.email !== undefined && params.email !== (await repo.findById(id))?.email;
      return update(id, { ...params, ...(changed ? { emailVerifiedAt: at } : {}) });
    },
    async updateStatus(id, status) {
      return update(id, { status });
    },
    async updateRole(id, role, cinemaId) {
      return update(id, { role, cinemaId });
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
