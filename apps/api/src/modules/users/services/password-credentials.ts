import type { Knex } from 'knex';

/** Passwords of users, owned by the auth module. */
export interface PasswordCredentials {
  /** Slow on purpose: call it before opening a transaction. */
  hashPassword(password: string): Promise<string>;
  /** Adds a password or replaces the current one. The user row must be locked first. */
  setPasswordHash(trx: Knex.Transaction, userId: string, secretHash: string): Promise<void>;
}
