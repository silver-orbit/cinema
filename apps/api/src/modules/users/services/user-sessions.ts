import type { Knex } from 'knex';
// Type-only: no runtime import, so users does not depend on auth when the app starts.
import type { SessionRevokedReason } from '@/modules/auth';

/** Sessions of users, owned by the auth module. */
export interface UserSessions {
  /** Signs the user out everywhere; access tokens already issued last until they expire. */
  revokeSessions(
    trx: Knex.Transaction,
    userId: string,
    reason: SessionRevokedReason,
  ): Promise<unknown>;
}
