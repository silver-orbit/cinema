import type { NewUser, UpdateProfileParams, User } from '@/modules/users';
import type { Knex } from 'knex';

export interface AuthUsers {
  findByEmail(email: string): Promise<User | undefined>;
  with(trx: Knex.Transaction): AuthUserTransaction;
}

interface AuthUserTransaction {
  findByEmail(email: string): Promise<User | undefined>;
  lockById(id: string): Promise<User | undefined>;
  createIfEmailFree(user: NewUser): Promise<User | undefined>;
  updateProfile(id: string, changes: UpdateProfileParams): Promise<User | undefined>;
  markEmailVerified(id: string, at: Date): Promise<void>;
}
