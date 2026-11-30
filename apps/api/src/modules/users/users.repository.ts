import { toOffset, toOrderBy, type Page } from '@/common/requests';
import type { Db } from '@repo/backend/database';
import type { ListUsersQuery, User } from './users.schemas';

type UserRow = {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role: User['role'];
  status: User['status'];
  email_verified_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

const USER_COLUMNS: (keyof UserRow)[] = [
  'id',
  'email',
  'full_name',
  'phone',
  'role',
  'status',
  'email_verified_at',
  'created_at',
  'updated_at',
];

const SORT_COLUMNS = { createdAt: 'created_at', email: 'email', fullName: 'full_name' };

const toUser = (row: UserRow): User => ({
  id: row.id,
  email: row.email,
  fullName: row.full_name,
  phone: row.phone,
  role: row.role,
  status: row.status,
  emailVerified: row.email_verified_at !== null,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export function createUsersRepository(db: Db) {
  return {
    async list(query: ListUsersQuery): Promise<Page<User>> {
      const filtered = () => {
        const qb = db<UserRow>('users');
        if (query.q)
          qb.where((w) =>
            w.whereILike('email', `%${query.q}%`).orWhereILike('full_name', `%${query.q}%`),
          );
        if (query.role) qb.where('role', query.role);
        if (query.status) qb.where('status', query.status);
        return qb;
      };
      const { limit, offset } = toOffset(query);

      const [rows, countRow] = await Promise.all([
        filtered()
          .select<UserRow[]>(USER_COLUMNS)
          .orderBy(toOrderBy(query.sort, SORT_COLUMNS))
          .limit(limit)
          .offset(offset),
        filtered().count<{ count: string }>({ count: '*' }).first(),
      ]);

      return {
        items: rows.map(toUser),
        page: query.page,
        limit: query.limit,
        total: Number(countRow?.count ?? 0),
      };
    },

    async findById(id: string) {
      const row = await db<UserRow>('users').where({ id }).first(USER_COLUMNS);
      return row ? toUser(row) : undefined;
    },
  };
}

export type UsersRepository = ReturnType<typeof createUsersRepository>;
