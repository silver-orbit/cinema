import { toOffset, toOrderBy } from '@/common/requests';
import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import type {
  AdminUpdateUserParams,
  ListUsersParams,
  NewUser,
  UpdateProfileParams,
  User,
  UserSortField,
} from './users.model';

type UserRow = {
  id: string;
  email: string;
  email_verified_at: Date | null;
  full_name: string;
  phone: string | null;
  date_of_birth: string | null;
  role: User['role'];
  cinema_id: string | null;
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
  'cinema_id',
  'status',
  'created_at',
  'updated_at',
];

const SORT_COLUMNS: Record<UserSortField, string> = {
  createdAt: 'created_at',
  email: 'email',
  fullName: 'full_name',
};

export class UsersRepository<T extends Db = Db> {
  constructor(private readonly db: T) {}

  with(trx: Knex.Transaction): UsersRepository<Knex.Transaction> {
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
    if (query.emailVerified === true) filtered.whereNotNull('email_verified_at');
    if (query.emailVerified === false) filtered.whereNull('email_verified_at');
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
  async lockById(this: UsersRepository<Knex.Transaction>, id: string): Promise<User | undefined> {
    const row = await this.users().where({ id }).forUpdate().first(USER_COLUMNS);
    return row && toUser(row);
  }

  /** Writes the profile columns only, so a request body can never reach `role`, `status` or `email`. */
  async updateProfile(id: string, params: UpdateProfileParams): Promise<User | undefined> {
    return this.update(id, profileColumns(params));
  }

  /** A changed email is marked verified at `at`; the same email keeps its verification. */
  async updateByAdmin(
    this: UsersRepository<Knex.Transaction>,
    id: string,
    { email, ...profile }: AdminUpdateUserParams,
    at: Date,
  ): Promise<User | undefined> {
    const emailColumns =
      email === undefined
        ? {}
        : {
            email,
            email_verified_at: this.db.raw<Date | null>(
              'CASE WHEN email = ? THEN email_verified_at ELSE ?::timestamptz END',
              [email, at],
            ),
          };
    return this.update(id, { ...profileColumns(profile), ...emailColumns });
  }

  async updateRole(
    this: UsersRepository<Knex.Transaction>,
    id: string,
    role: User['role'],
    cinemaId: string | null,
  ): Promise<User | undefined> {
    return this.update(id, { role, cinema_id: cinemaId });
  }

  async updateStatus(
    this: UsersRepository<Knex.Transaction>,
    id: string,
    status: User['status'],
  ): Promise<User | undefined> {
    return this.update(id, { status });
  }

  // Lock the actor up front because inserting the audit log also locks that row.
  async lockForAdminWrite(
    this: UsersRepository<Knex.Transaction>,
    actorId: string,
    targetId: string,
    includeActiveAdmins = false,
  ): Promise<User[]> {
    const query = this.users().whereIn('id', [actorId, targetId]);
    if (includeActiveAdmins) query.orWhere({ role: 'admin', status: 'active' });
    const rows = await query.orderBy('id').forUpdate().select<UserRow[]>(USER_COLUMNS);
    return rows.map(toUser);
  }

  private async update(id: string, columns: Knex.DbRecord<UserRow>): Promise<User | undefined> {
    const [row] = await this.users()
      .where({ id })
      .update({ ...columns, updated_at: this.db.fn.now() })
      .returning<UserRow[]>(USER_COLUMNS);
    return row && toUser(row);
  }

  async createIfEmailFree(
    this: UsersRepository<Knex.Transaction>,
    user: NewUser,
  ): Promise<User | undefined> {
    const [row] = await this.users()
      .insert({
        email: user.email,
        full_name: user.fullName,
        role: user.role,
        cinema_id: user.cinemaId ?? null,
        email_verified_at: user.emailVerifiedAt,
      })
      .onConflict('email')
      .ignore()
      .returning<UserRow[]>(USER_COLUMNS);
    return row && toUser(row);
  }

  /** Keeps an earlier verification time. */
  async markEmailVerified(
    this: UsersRepository<Knex.Transaction>,
    id: string,
    at: Date,
  ): Promise<void> {
    await this.users()
      .where({ id })
      .whereNull('email_verified_at')
      .update({ email_verified_at: at, updated_at: at });
  }

  /** Email must already be lower case. Writes `email` only and preserves `email_verified_at`. */
  async updateEmail(
    this: UsersRepository<Knex.Transaction>,
    id: string,
    email: string,
  ): Promise<User | undefined> {
    return this.update(id, { email });
  }
}

function profileColumns(
  params: UpdateProfileParams,
): Partial<Pick<UserRow, 'full_name' | 'phone' | 'date_of_birth'>> {
  const columns: ReturnType<typeof profileColumns> = {};
  if (params.fullName !== undefined) columns.full_name = params.fullName;
  if (params.phone !== undefined) columns.phone = params.phone;
  if (params.dateOfBirth !== undefined) columns.date_of_birth = params.dateOfBirth;
  return columns;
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
    cinemaId: row.cinema_id,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** `%` and `_` in a search term match literally. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}
