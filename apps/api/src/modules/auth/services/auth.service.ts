import type { AccessTokenService } from '@/common/auth';
import type { User } from '@/modules/users';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import {
  AccountBannedException,
  EmailNotVerifiedException,
  InvalidCredentialsException,
  InvalidRefreshTokenException,
} from '../auth.errors';
import type { AuthSession, ClientInfo, SessionRevokedReason } from '../model/auth.model';
import type { AuthRepository } from '../model/auth.repository';
import {
  isSessionActive,
  MAX_ACTIVE_SESSIONS,
  newSessionExpiry,
  nextIdleExpiry,
} from './auth.policy';
import type { AuthUsers } from './auth.ports';
import { verifyPassword } from './password';
import { digestRefreshToken, newRefreshToken } from './refresh-token';

type CreateSessionOptions = {
  remember: boolean;
  client: ClientInfo;
};

export type LoginInput = CreateSessionOptions & {
  /** Lower case. */
  email: string;
  password: string;
};

export type SignInResult = {
  session: AuthSession;
  /** Only its digest is stored. */
  refreshToken: string;
  accessToken: string;
  /** Seconds. */
  expiresIn: number;
};

/** Unknown emails also perform a password identity lookup. */
const NIL_UUID = '00000000-0000-0000-0000-000000000000';

// Lock order: user → identity → session → refresh token.
export class AuthService {
  constructor(
    private readonly db: Db,
    private readonly users: AuthUsers,
    private readonly repository: AuthRepository,
    private readonly accessTokens: AccessTokenService,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /** Runs bcrypt before taking locks, then checks the same credentials inside the transaction. */
  async login({ email, password, remember, client }: LoginInput): Promise<SignInResult> {
    const user = await this.users.findByEmail(email);
    const identity = await this.repository.findIdentity(user?.id ?? NIL_UUID, 'password');
    const valid = await verifyPassword(password, identity?.secretHash ?? null);
    if (!user || !identity || !valid) throw new InvalidCredentialsException();

    return this.db.transaction(async (trx) => {
      const lockedUser = await this.users.with(trx).lockById(user.id);
      if (!lockedUser || lockedUser.email !== email) throw new InvalidCredentialsException();

      const auth = this.repository.with(trx);
      const lockedIdentity = await auth.lockPasswordIdentity(lockedUser.id);
      if (lockedIdentity?.id !== identity.id || lockedIdentity.secretHash !== identity.secretHash) {
        throw new InvalidCredentialsException();
      }
      assertCanSignIn(lockedUser);

      const now = this.clock();
      await auth.markIdentityUsed(lockedIdentity.id, now);
      return this.openSession(auth, lockedUser, { remember, client }, now);
    });
  }

  async refresh(refreshToken: string | undefined): Promise<SignInResult> {
    if (!refreshToken) throw new InvalidRefreshTokenException();
    const digest = digestRefreshToken(refreshToken);
    const owner = await this.repository.findRefreshTokenOwner(digest);
    if (!owner) throw new InvalidRefreshTokenException();

    const result = await this.db.transaction(async (trx) => {
      const user = await this.users.with(trx).lockById(owner.userId);
      if (!user) return null;

      const auth = this.repository.with(trx);
      const session = await auth.lockSession(owner.sessionId);
      if (!session || session.userId !== user.id) return null;

      const storedToken = await auth.lockRefreshToken(digest);
      if (!storedToken || storedToken.sessionId !== session.id) return null;
      const now = this.clock();

      // Commit the revocation before throwing the HTTP error.
      if (storedToken.consumedAt) {
        await auth.revokeSessionsByIds([session.id], 'replay', now);
        return null;
      }
      if (!isSessionActive(session, now) || user.status !== 'active') return null;

      const idleExpiresAt = nextIdleExpiry(session, now);
      await auth.consumeRefreshToken(storedToken.id, now);
      await auth.markSessionRefreshed(session.id, now, idleExpiresAt);
      const nextRefreshToken = newRefreshToken();
      await auth.addRefreshToken(session.id, digestRefreshToken(nextRefreshToken), now);

      return this.issueTokens(
        user,
        { ...session, lastRefreshedAt: now, idleExpiresAt },
        nextRefreshToken,
      );
    });

    if (!result) throw new InvalidRefreshTokenException();
    return result;
  }

  /** A rotated token still identifies the session to revoke. */
  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    const owner = await this.repository.findRefreshTokenOwner(digestRefreshToken(refreshToken));
    if (!owner) return;

    await this.db.transaction(async (trx) => {
      const user = await this.users.with(trx).lockById(owner.userId);
      if (!user) return;
      await this.repository
        .with(trx)
        .revokeSessionsByIds([owner.sessionId], 'logout', this.clock());
    });
  }

  async logoutAll(userId: string): Promise<void> {
    await this.db.transaction((trx) => this.revokeSessions(trx, userId, 'logout_all'));
  }

  async ownsRefreshToken(userId: string, refreshToken: string | undefined): Promise<boolean> {
    if (!refreshToken) return false;
    const owner = await this.repository.findRefreshTokenOwner(digestRefreshToken(refreshToken));
    return owner?.userId === userId;
  }

  /** Opens a session for a user whose identity the caller has authenticated. */
  async createSession(
    trx: Knex.Transaction,
    userId: string,
    options: CreateSessionOptions,
  ): Promise<SignInResult> {
    const user = await this.users.with(trx).lockById(userId);
    if (!user) throw new InvalidCredentialsException();
    assertCanSignIn(user);
    return this.openSession(this.repository.with(trx), user, options, this.clock());
  }

  async revokeSessions(
    trx: Knex.Transaction,
    userId: string,
    reason: SessionRevokedReason,
    { exceptSessionId }: { exceptSessionId?: string } = {},
  ): Promise<number> {
    await this.users.with(trx).lockById(userId);
    return this.repository
      .with(trx)
      .revokeActiveSessionsOf(userId, reason, this.clock(), exceptSessionId);
  }

  /** The user row is already locked. */
  private async openSession(
    auth: AuthRepository<Knex.Transaction>,
    user: User,
    { remember, client }: CreateSessionOptions,
    now: Date,
  ): Promise<SignInResult> {
    const active = await auth.listActiveSessions(user.id, now);
    const overflow = active.length - (MAX_ACTIVE_SESSIONS - 1);
    if (overflow > 0) {
      await auth.revokeSessionsByIds(
        active.slice(0, overflow).map(({ id }) => id),
        'session_limit',
        now,
      );
    }

    const session = await auth.createSession({
      userId: user.id,
      remember,
      client,
      createdAt: now,
      ...newSessionExpiry(remember, now),
    });
    const refreshToken = newRefreshToken();
    await auth.addRefreshToken(session.id, digestRefreshToken(refreshToken), now);

    return this.issueTokens(user, session, refreshToken);
  }

  private async issueTokens(
    user: User,
    session: AuthSession,
    refreshToken: string,
  ): Promise<SignInResult> {
    const accessToken = await this.accessTokens.issue({
      userId: user.id,
      sessionId: session.id,
      role: user.role,
      cinemaId: user.cinemaId ?? undefined,
    });
    return { session, refreshToken, accessToken, expiresIn: this.accessTokens.ttlSeconds };
  }
}

function assertCanSignIn(user: User) {
  if (user.status === 'banned') throw new AccountBannedException();
  if (!user.emailVerifiedAt) throw new EmailNotVerifiedException();
}
