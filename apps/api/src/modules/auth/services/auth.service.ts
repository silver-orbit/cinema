import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { AccessTokenService } from '@/common/auth';
import type { User, UsersRepository } from '@/modules/users';
import {
  AccountBannedException,
  EmailNotVerifiedException,
  InvalidCredentialsException,
} from '../auth.errors';
import type { AuthSession, ClientInfo, SessionRevokedReason } from '../model/auth.model';
import type { AuthRepository } from '../model/auth.repository';
import { MAX_ACTIVE_SESSIONS, newSessionExpiry } from './auth.policy';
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
    private readonly users: UsersRepository,
    private readonly repository: AuthRepository,
    private readonly accessTokens: AccessTokenService,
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

      const now = new Date();
      await auth.markIdentityUsed(lockedIdentity.id, now);
      return this.openSession(auth, lockedUser, { remember, client }, now);
    });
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
    return this.openSession(this.repository.with(trx), user, options, new Date());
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
      .revokeActiveSessionsOf(userId, reason, new Date(), exceptSessionId);
  }

  /** The user row is already locked. */
  private async openSession(
    auth: AuthRepository,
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

    const accessToken = await this.accessTokens.issue({
      userId: user.id,
      sessionId: session.id,
      role: user.role,
    });
    return { session, refreshToken, accessToken, expiresIn: this.accessTokens.ttlSeconds };
  }
}

function assertCanSignIn(user: User) {
  if (user.status === 'banned') throw new AccountBannedException();
  if (!user.emailVerifiedAt) throw new EmailNotVerifiedException();
}
