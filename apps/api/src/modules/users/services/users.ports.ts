import type { AuthProvider, SessionRevokedReason } from '@/modules/auth';
import type { Knex } from 'knex';

export interface AssignmentCinemas {
  lockAssignable(trx: Knex.Transaction, ids: readonly string[]): Promise<Set<string>>;
}

/** Passwords of users, owned by the auth module. */
export interface PasswordCredentials {
  /** Slow on purpose: call it before opening a transaction. */
  hashPassword(password: string): Promise<string>;
  /** Adds a password or replaces the current one. The user row must be locked first. */
  setPasswordHash(trx: Knex.Transaction, userId: string, secretHash: string): Promise<void>;
}

/** Sign-in methods of users, owned by the auth module. */
export interface SignInMethods {
  /** Providers per user id; users without any identity are missing from the map. */
  providersOf(userIds: string[]): Promise<Map<string, AuthProvider[]>>;
}

/** Sessions of users, owned by the auth module. */
export interface UserSessions {
  /** Signs the user out everywhere; permission routes check the session again. */
  revokeSessions(
    trx: Knex.Transaction,
    userId: string,
    reason: SessionRevokedReason,
  ): Promise<unknown>;
}
