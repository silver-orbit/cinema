import type { Knex } from 'knex';

/** Sessions of users, owned by the auth module. */
export interface UserSessions {
  /** Signs the user out everywhere; access tokens already issued last until they expire. */
  revokeSessions(
    trx: Knex.Transaction,
    userId: string,
    reason: 'role_changed' | 'account_banned' | 'password_reset',
  ): Promise<unknown>;
}
