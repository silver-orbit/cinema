import type { Knex } from 'knex';
import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import { toOffset, toOrderBy } from '@/common/requests';
import type { ListUsersParams, NewUser, ProfileChanges, User, UserSortField } from './users.model';

type UserRow = {
  id: string;
  email: string;
  email_verified_at: Date | null;
  full_name: string;
  phone: string | null;
  date_of_birth: string | null;
  role: User['role'];
  status: User['status'];
  created_at: Date;
  updated_at: Date;
};

const USER_COLUMNS: (keyof UserRow)[] = [
  'id',
  'email',
  'email_verified_at',
  'full_name',
  'phone',
  'date_of_birth',
  'role',
  'status',
  'created_at',
  'updated_at',
];

const SORT_COLUMNS: Record<UserSortField, string> = {
  createdAt: 'created_at',
  email: 'email',
  fullName: 'full_name',
};

export class UsersRepository {
  constructor(private readonly db: Db) {}

  with(trx: Knex.Transaction): UsersRepository {
    return new UsersRepository(trx);
  }

  private users() {
    return this.db<UserRow>('users');
  }

  async list(query: ListUsersParams): Promise<Page<User>> {
    const filtered = this.users();
    if (query.q) {
      const pattern = `%${escapeLike(query.q)}%`;
      filtered.where((w) => w.whereILike('email', pattern).orWhereILike('full_name', pattern));
    }
    if (query.role) filtered.where('role', query.role);
    if (query.status) filtered.where('status', query.status);
    const { limit, offset } = toOffset(query);

    const [rows, total] = await Promise.all([
      filtered
        .clone()
        .select<UserRow[]>(USER_COLUMNS)
        // `id` last keeps paging stable.
        .orderBy([...toOrderBy(query.sort, SORT_COLUMNS), { column: 'id', order: 'asc' }])
        .limit(limit)
        .offset(offset),
      filtered.clone().count<{ count: string }>({ count: '*' }).first(),
    ]);

    return {
      items: rows.map(toUser),
      page: query.page,
      limit: query.limit,
      total: Number(total?.count ?? 0),
    };
  }

  async findById(id: string): Promise<User | undefined> {
    const row = await this.users().where({ id }).first(USER_COLUMNS);
    return row && toUser(row);
  }

  /** Email must already be lower case. */
  async findByEmail(email: string): Promise<User | undefined> {
    const row = await this.users().where({ email }).first(USER_COLUMNS);
    return row && toUser(row);
  }

  /** Acquire before other auth locks. Requires a transaction. */
  async lockById(id: string): Promise<User | undefined> {
    const row = await this.users().where({ id }).forUpdate().first(USER_COLUMNS);
    return row && toUser(row);
  }

  /**
   * Reads `auth_identities`, a table of the auth module, only to tell whether a password is set.
   * A query here avoids a users → auth dependency, since auth already depends on users.
   */
  async hasPassword(userId: string): Promise<boolean> {
    const row = await this.db<{ id: string; user_id: string; provider: string }>('auth_identities')
      .where({ user_id: userId, provider: 'password' })
      .first('id');
    return row !== undefined;
  }

  /** Writes the profile columns only, so a request body can never reach `role`, `status` or `email`. */
  async updateProfile(id: string, changes: ProfileChanges): Promise<User | undefined> {
    const columns: Partial<Pick<UserRow, 'full_name' | 'phone' | 'date_of_birth'>> = {};
    if (changes.fullName !== undefined) columns.full_name = changes.fullName;
    if (changes.phone !== undefined) columns.phone = changes.phone;
    if (changes.dateOfBirth !== undefined) columns.date_of_birth = changes.dateOfBirth;

    const [row] = await this.users()
      .where({ id })
      .update({ ...columns, updated_at: this.db.fn.now() })
      .returning<UserRow[]>(USER_COLUMNS);
    return row && toUser(row);
  }

  async createIfEmailFree(user: NewUser): Promise<User | undefined> {
    const [row] = await this.users()
      .insert({
        email: user.email,
        full_name: user.fullName,
        role: user.role,
        email_verified_at: user.emailVerifiedAt,
      })
      .onConflict('email')
      .ignore()
      .returning<UserRow[]>(USER_COLUMNS);
    return row && toUser(row);
  }
}

function toUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    emailVerifiedAt: row.email_verified_at,
    fullName: row.full_name,
    phone: row.phone,
    dateOfBirth: row.date_of_birth,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** `%` and `_` in a search term match literally. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}
