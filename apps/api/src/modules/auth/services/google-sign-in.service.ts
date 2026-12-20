import { ConflictException } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { AccountBannedException } from '../auth.errors';
import type { ClientInfo } from '../model/auth.model';
import type { AuthRepository } from '../model/auth.repository';
import type { AuthUsers } from './auth.ports';
import type { AuthService, SignInResult } from './auth.service';
import type { GoogleProfile } from './google-id-token.verifier';

export type GoogleSignInInput = {
  /** The ID token from the Google button. */
  credential: string;
  remember: boolean;
  client: ClientInfo;
};

export type GoogleTokenVerifier = {
  verify(credential: string): Promise<GoogleProfile>;
};

/** Max length of `users.full_name`. */
const FULL_NAME_MAX = 100;

// Lock order: user → identity → session, as in AuthService.
export class GoogleSignInService {
  constructor(
    private readonly db: Db,
    private readonly users: AuthUsers,
    private readonly repository: AuthRepository,
    private readonly sessions: AuthService,
    private readonly verifier: GoogleTokenVerifier,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /** Verifies the token outside the transaction, then finds, links or creates the user. */
  async signIn({ credential, remember, client }: GoogleSignInInput): Promise<SignInResult> {
    const google = await this.verifier.verify(credential);

    return this.db.transaction(async (trx) => {
      const userId = await this.resolveUser(trx, google, this.clock());
      // Linking and the session commit together: a failed session leaves no new link.
      return this.sessions.createSession(trx, userId, { remember, client });
    });
  }

  private async resolveUser(
    trx: Knex.Transaction,
    google: GoogleProfile,
    now: Date,
  ): Promise<string> {
    const users = this.users.with(trx);
    const auth = this.repository.with(trx);

    // 1. This Google account is already linked.
    const linked = await auth.findIdentityBySubject('google', google.subject);
    if (linked) {
      await users.lockById(linked.userId);
      await auth.markIdentityUsed(linked.id, now);
      return linked.userId;
    }

    // 2. An account with the same email exists: link to it.
    const existing = await users.findByEmail(google.email);
    if (existing) {
      const user = await users.lockById(existing.id);
      // The email changed between the read and the lock.
      if (!user || user.email !== google.email) throw new ConflictException();
      if (user.status === 'banned') throw new AccountBannedException();

      if (!user.emailVerifiedAt) {
        // Pre-hijacking: whoever registered this unverified email may not own it. Google proves
        // ownership, so drop their password and sessions before handing the account over.
        await auth.deletePasswordIdentity(user.id);
        await this.sessions.revokeSessions(trx, user.id, 'google_linked');
        await users.markEmailVerified(user.id, now);
      }
      await this.link(auth, user.id, google, now);
      return user.id;
    }

    // 3. No account yet: create a verified customer without a password.
    const created = await users.createIfEmailFree({
      email: google.email,
      fullName: (google.name ?? google.email.split('@')[0] ?? google.email).slice(0, FULL_NAME_MAX),
      role: 'customer',
      emailVerifiedAt: now,
    });
    // Someone signed up with this email in the meantime; the client may retry.
    if (!created) throw new ConflictException();
    await this.link(auth, created.id, google, now);
    return created.id;
  }

  private async link(
    auth: AuthRepository<Knex.Transaction>,
    userId: string,
    google: GoogleProfile,
    now: Date,
  ): Promise<void> {
    const identity = await auth.createGoogleIdentityIfFree(userId, google.subject, now);
    // Another request linked this Google account, or the user has another Google account linked.
    if (!identity) throw new ConflictException();
  }
}
