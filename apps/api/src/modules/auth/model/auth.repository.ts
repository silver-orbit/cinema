import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type {
  AuthIdentity,
  AuthProvider,
  AuthSession,
  NewSession,
  SessionRevokedReason,
} from './auth.model';

type IdentityRow = {
  id: string;
  user_id: string;
  provider: AuthProvider;
  subject: string;
  secret_hash: string | null;
  created_at: Date;
  updated_at: Date;
  last_used_at: Date | null;
};

type SessionRow = {
  id: string;
  user_id: string;
  remember: boolean;
  created_at: Date;
  last_refreshed_at: Date;
  idle_expires_at: Date;
  absolute_expires_at: Date;
  revoked_at: Date | null;
  revoked_reason: SessionRevokedReason | null;
  user_agent: string | null;
  ip_address: string | null;
};

type RefreshTokenRow = {
  id: string;
  session_id: string;
  token_digest: string;
  created_at: Date;
  consumed_at: Date | null;
};

/** `lock…` methods need a transaction (`with(trx)`). */
export class AuthRepository<T extends Db = Db> {
  constructor(private readonly db: T) {}

  with(trx: Knex.Transaction): AuthRepository<Knex.Transaction> {
    return new AuthRepository(trx);
  }

  private identities() {
    return this.db<IdentityRow>('auth_identities');
  }

  private sessions() {
    return this.db<SessionRow>('auth_sessions');
  }

  private tokens() {
    return this.db<RefreshTokenRow>('auth_refresh_tokens');
  }

  // Identities

  async findIdentity(userId: string, provider: AuthProvider): Promise<AuthIdentity | undefined> {
    const row = await this.identities().where({ user_id: userId, provider }).first();
    return row && toIdentity(row);
  }

  async lockPasswordIdentity(
    this: AuthRepository<Knex.Transaction>,
    userId: string,
  ): Promise<AuthIdentity | undefined> {
    const row = await this.identities()
      .where({ user_id: userId, provider: 'password' })
      .forUpdate()
      .first();
    return row && toIdentity(row);
  }

  async createPasswordIdentity(
    this: AuthRepository<Knex.Transaction>,
    userId: string,
    secretHash: string,
  ): Promise<void> {
    await this.identities().insert({
      user_id: userId,
      provider: 'password',
      subject: userId,
      secret_hash: secretHash,
    });
  }

  async markIdentityUsed(
    this: AuthRepository<Knex.Transaction>,
    id: string,
    at: Date,
  ): Promise<void> {
    await this.identities().where({ id }).update({ last_used_at: at });
  }

  /** The user row must be locked first. */
  async updatePasswordHash(
    this: AuthRepository<Knex.Transaction>,
    id: string,
    secretHash: string,
    at: Date,
  ): Promise<void> {
    await this.identities().where({ id }).update({ secret_hash: secretHash, updated_at: at });
  }

  /** `subject` is the provider's account id, such as Google's `sub`. */
  async findIdentityBySubject(
    provider: AuthProvider,
    subject: string,
  ): Promise<AuthIdentity | undefined> {
    const row = await this.identities().where({ provider, subject }).first();
    return row && toIdentity(row);
  }

  /** Undefined when the Google account or the user is already linked (a concurrent request). */
  async createGoogleIdentityIfFree(
    this: AuthRepository<Knex.Transaction>,
    userId: string,
    subject: string,
    at: Date,
  ): Promise<AuthIdentity | undefined> {
    const [row] = await this.identities()
      .insert({ user_id: userId, provider: 'google', subject, last_used_at: at })
      .onConflict()
      .ignore()
      .returning<IdentityRow[]>('*');
    return row && toIdentity(row);
  }

  /** The user row must be locked first. */
  async deletePasswordIdentity(
    this: AuthRepository<Knex.Transaction>,
    userId: string,
  ): Promise<void> {
    await this.identities().where({ user_id: userId, provider: 'password' }).delete();
  }

  // Sessions

  async createSession(
    this: AuthRepository<Knex.Transaction>,
    session: NewSession,
  ): Promise<AuthSession> {
    const [row] = await this.sessions()
      .insert({
        user_id: session.userId,
        remember: session.remember,
        created_at: session.createdAt,
        last_refreshed_at: session.createdAt,
        idle_expires_at: session.idleExpiresAt,
        absolute_expires_at: session.absoluteExpiresAt,
        user_agent: session.client.userAgent,
        ip_address: session.client.ipAddress,
      })
      .returning('*');
    return toSession(row);
  }

  async hasActiveSession(userId: string, sessionId: string, now: Date): Promise<boolean> {
    return !!(await this.activeSessionsOf(userId, now).where({ id: sessionId }).first('id'));
  }

  async lockSession(
    this: AuthRepository<Knex.Transaction>,
    id: string,
  ): Promise<AuthSession | undefined> {
    const row = await this.sessions().where({ id }).forUpdate().first();
    return row && toSession(row);
  }

  /** Defaults to oldest refresh first (session-limit eviction). Pass `'desc'` for newest first. */
  async listActiveSessions(
    userId: string,
    now: Date,
    order: 'asc' | 'desc' = 'asc',
  ): Promise<AuthSession[]> {
    const rows = await this.activeSessionsOf(userId, now).orderBy([
      { column: 'last_refreshed_at', order },
      { column: 'id', order },
    ]);
    return rows.map(toSession);
  }

  async markSessionRefreshed(
    this: AuthRepository<Knex.Transaction>,
    id: string,
    at: Date,
    idleExpiresAt: Date,
  ): Promise<void> {
    await this.sessions()
      .where({ id })
      .update({ last_refreshed_at: at, idle_expires_at: idleExpiresAt });
  }

  async revokeSessionsByIds(
    this: AuthRepository<Knex.Transaction>,
    ids: string[],
    reason: SessionRevokedReason,
    at: Date,
  ): Promise<void> {
    if (ids.length === 0) return;
    await this.sessions()
      .whereIn('id', ids)
      .whereNull('revoked_at')
      .update({ revoked_at: at, revoked_reason: reason });
  }

  async revokeActiveSessionsOf(
    this: AuthRepository<Knex.Transaction>,
    userId: string,
    reason: SessionRevokedReason,
    at: Date,
    exceptId?: string,
  ): Promise<number> {
    const query = this.activeSessionsOf(userId, at);
    if (exceptId) query.whereNot('id', exceptId);
    return query.update({ revoked_at: at, revoked_reason: reason });
  }

  private activeSessionsOf(userId: string, now: Date) {
    return this.sessions()
      .where({ user_id: userId })
      .whereNull('revoked_at')
      .where('idle_expires_at', '>', now)
      .where('absolute_expires_at', '>', now);
  }

  // Refresh tokens

  async addRefreshToken(
    this: AuthRepository<Knex.Transaction>,
    sessionId: string,
    digest: string,
    at: Date,
  ): Promise<void> {
    await this.tokens().insert({ session_id: sessionId, token_digest: digest, created_at: at });
  }

  /** Matches consumed tokens too. Takes no lock. */
  async findRefreshTokenOwner(
    digest: string,
  ): Promise<{ sessionId: string; userId: string } | undefined> {
    const row = await this.tokens()
      .join('auth_sessions', 'auth_sessions.id', 'auth_refresh_tokens.session_id')
      .where('auth_refresh_tokens.token_digest', digest)
      .first<{ session_id: string; user_id: string } | undefined>(
        'auth_refresh_tokens.session_id',
        'auth_sessions.user_id',
      );
    return row && { sessionId: row.session_id, userId: row.user_id };
  }

  async lockRefreshToken(
    this: AuthRepository<Knex.Transaction>,
    digest: string,
  ): Promise<{ id: string; sessionId: string; consumedAt: Date | null } | undefined> {
    const row = await this.tokens()
      .where({ token_digest: digest })
      .forUpdate()
      .first('id', 'session_id', 'consumed_at');
    return row && { id: row.id, sessionId: row.session_id, consumedAt: row.consumed_at };
  }

  async consumeRefreshToken(
    this: AuthRepository<Knex.Transaction>,
    id: string,
    at: Date,
  ): Promise<void> {
    await this.tokens().where({ id }).update({ consumed_at: at });
  }
}

function toIdentity(row: IdentityRow): AuthIdentity {
  return {
    id: row.id,
    userId: row.user_id,
    provider: row.provider,
    secretHash: row.secret_hash,
  };
}

function toSession(row: SessionRow): AuthSession {
  return {
    id: row.id,
    userId: row.user_id,
    remember: row.remember,
    createdAt: row.created_at,
    lastRefreshedAt: row.last_refreshed_at,
    idleExpiresAt: row.idle_expires_at,
    absoluteExpiresAt: row.absolute_expires_at,
    revokedAt: row.revoked_at,
    revokedReason: row.revoked_reason,
    userAgent: row.user_agent,
    ipAddress: row.ip_address,
  };
}
