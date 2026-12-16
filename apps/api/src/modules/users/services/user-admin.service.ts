import { ForbiddenException } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { isCinemaRole, type Role } from '@repo/contracts';
import type { Knex } from 'knex';
import {
  diffChanges,
  type AuditAction,
  type AuditContext,
  type AuditLogsService,
  type NewAuditLog,
} from '@/modules/audit-logs';
import {
  EMPLOYEE_ROLES,
  type AdminUpdateUserParams,
  type EmployeeRole,
  type User,
} from '../model/users.model';
import type { UsersRepository } from '../model/users.repository';
import {
  AssignmentCinemaNotFoundException,
  InvalidCinemaException,
  CannotBanSelfException,
  CannotChangeOwnRoleException,
  LastAdminException,
  UserAlreadyActiveException,
  UserAlreadyBannedException,
  UserEmailTakenException,
  UserNotFoundException,
} from '../users.errors';
import type { AssignmentCinemas } from './assignment-cinemas';
import type { PasswordCredentials } from './password-credentials';
import type { SignInMethods } from './sign-in-methods';
import { isUniqueViolation } from './unique-violation';
import type { UserSessions } from './user-sessions';
import type { AdminUser } from './users.service';

export type CreateEmployeeInput = {
  /** Lower case. */
  email: string;
  fullName: string;
  role: EmployeeRole;
  cinemaId?: string;
  password: string;
};

const DETAIL_FIELDS = ['fullName', 'email', 'phone', 'dateOfBirth'] as const;

/**
 * What admins change on other accounts. Each action writes its audit log in the same transaction.
 * Lock order: users by id → identity → sessions.
 */
export class UserAdminService {
  constructor(
    private readonly db: Db,
    private readonly users: UsersRepository,
    private readonly signInMethods: SignInMethods,
    private readonly sessions: UserSessions,
    private readonly passwords: PasswordCredentials,
    private readonly auditLogs: Pick<AuditLogsService, 'record'>,
    private readonly cinemas: AssignmentCinemas,
  ) {}

  /** Counts the email as verified: a shared mailbox such as `letan@cinova.vn` may not exist. */
  async createEmployee(
    { email, fullName, role, cinemaId, password }: CreateEmployeeInput,
    audit: AuditContext,
  ): Promise<AdminUser> {
    const secretHash = await this.passwords.hashPassword(password);

    const created = await this.db.transaction(async (trx) => {
      await this.validateAssignment(trx, role, cinemaId ?? null);
      const user = await this.users
        .with(trx)
        .createIfEmailFree({ email, fullName, role, cinemaId, emailVerifiedAt: new Date() });
      if (!user) throw new UserEmailTakenException();
      await this.passwords.setPasswordHash(trx, user.id, secretHash);
      const changes: NonNullable<NewAuditLog['changes']> = {
        email: [null, user.email],
        fullName: [null, user.fullName],
        role: [null, user.role],
      };
      if (user.cinemaId) changes.cinemaId = [null, user.cinemaId];
      await this.record(trx, 'user.create', user.id, audit, { changes, cinemaId: user.cinemaId });
      return user;
    });
    return this.withProviders(created);
  }

  async resetPassword(userId: string, newPassword: string, audit: AuditContext): Promise<void> {
    const secretHash = await this.passwords.hashPassword(newPassword);

    await this.db.transaction(async (trx) => {
      const users = this.users.with(trx);
      const lockedUsers = await users.lockForAdminWrite(audit.actorId, userId);
      const user = lockedUsers.find(({ id }) => id === userId);
      if (!user) throw new UserNotFoundException();
      if (!EMPLOYEE_ROLES.some((role) => role === user.role)) {
        throw new ForbiddenException({
          message: 'Only employee passwords can be reset by an admin',
        });
      }

      await this.passwords.setPasswordHash(trx, userId, secretHash);
      await this.sessions.revokeSessions(trx, userId, 'password_reset');
      await this.record(trx, 'user.password_reset', userId, audit);
    });
  }

  async update(
    userId: string,
    params: AdminUpdateUserParams,
    audit: AuditContext,
  ): Promise<AdminUser> {
    const updated = await this.db.transaction(async (trx) => {
      const users = this.users.with(trx);
      const lockedUsers = await users.lockForAdminWrite(audit.actorId, userId);
      const user = lockedUsers.find(({ id }) => id === userId);
      if (!user) throw new UserNotFoundException();

      if (params.email !== undefined && params.email !== user.email) {
        if (await users.findByEmail(params.email)) throw new UserEmailTakenException();
      }
      const saved = await users.updateByAdmin(userId, params, new Date()).catch((err: unknown) => {
        // Someone took the email after the check.
        if (isUniqueViolation(err)) throw new UserEmailTakenException({ cause: err });
        throw err;
      });
      if (!saved) throw new UserNotFoundException();

      const changes = diffChanges(user, saved, DETAIL_FIELDS);
      if (Object.keys(changes).length > 0) {
        await this.record(trx, 'user.update', userId, audit, { changes });
      }
      return saved;
    });
    return this.withProviders(updated);
  }

  async changeRole(userId: string, role: Role, audit: AuditContext, cinemaId?: string) {
    if (userId === audit.actorId) throw new CannotChangeOwnRoleException();
    return this.changeAssignment(userId, audit, role, cinemaId);
  }

  changeCinema(userId: string, cinemaId: string, audit: AuditContext) {
    return this.changeAssignment(userId, audit, undefined, cinemaId);
  }

  private async changeAssignment(
    userId: string,
    audit: AuditContext,
    requestedRole: Role | undefined,
    cinemaId: string | undefined,
  ): Promise<AdminUser> {
    const updated = await this.db.transaction(async (trx) => {
      const users = this.users.with(trx);
      const lockedUsers = await users.lockForAdminWrite(
        audit.actorId,
        userId,
        requestedRole !== undefined,
      );
      const user = lockedUsers.find(({ id }) => id === userId);
      if (!user) throw new UserNotFoundException();
      const role = requestedRole ?? user.role;
      const changedRole = user.role !== role;
      if (changedRole && isLastActiveAdmin(user, lockedUsers)) throw new LastAdminException();

      const nextCinema = cinemaId ?? (isCinemaRole(role) ? user.cinemaId : null);
      if (!changedRole && nextCinema === user.cinemaId) return user;
      await this.validateAssignment(trx, role, nextCinema);
      const saved = await users.updateRole(userId, role, nextCinema);
      if (!saved) throw new UserNotFoundException();
      await this.sessions.revokeSessions(
        trx,
        userId,
        changedRole ? 'role_changed' : 'cinema_changed',
      );
      const changes = diffChanges(user, saved, ['role', 'cinemaId']);
      await this.record(
        trx,
        changedRole ? 'user.role_change' : 'user.cinema_change',
        userId,
        audit,
        {
          changes,
          cinemaId: saved.cinemaId ?? user.cinemaId,
        },
      );
      return saved;
    });
    return this.withProviders(updated);
  }

  private async validateAssignment(trx: Knex.Transaction, role: Role, cinemaId: string | null) {
    if (isCinemaRole(role) !== (cinemaId !== null)) throw new InvalidCinemaException();
    if (cinemaId && !(await this.cinemas.lockAssignable(trx, [cinemaId])).has(cinemaId)) {
      throw new AssignmentCinemaNotFoundException();
    }
  }

  /** Login and Google sign-in answer 403 AUTH.ACCOUNT_BANNED from now on. */
  async ban(userId: string, reason: string | undefined, audit: AuditContext): Promise<AdminUser> {
    if (userId === audit.actorId) throw new CannotBanSelfException();

    const updated = await this.db.transaction(async (trx) => {
      const users = this.users.with(trx);
      const lockedUsers = await users.lockForAdminWrite(audit.actorId, userId, true);
      const user = lockedUsers.find(({ id }) => id === userId);
      if (!user) throw new UserNotFoundException();
      if (user.status === 'banned') throw new UserAlreadyBannedException();
      if (isLastActiveAdmin(user, lockedUsers)) throw new LastAdminException();

      const saved = await users.updateStatus(userId, 'banned');
      if (!saved) throw new UserNotFoundException();
      await this.sessions.revokeSessions(trx, userId, 'account_banned');
      const changes = diffChanges(user, saved, ['status']);
      await this.record(trx, 'user.ban', userId, audit, { changes, reason });
      return saved;
    });
    return this.withProviders(updated);
  }

  /** The user signs in again themselves: revoked sessions stay revoked. */
  async unban(userId: string, audit: AuditContext): Promise<AdminUser> {
    const updated = await this.db.transaction(async (trx) => {
      const users = this.users.with(trx);
      const lockedUsers = await users.lockForAdminWrite(audit.actorId, userId);
      const user = lockedUsers.find(({ id }) => id === userId);
      if (!user) throw new UserNotFoundException();
      if (user.status === 'active') throw new UserAlreadyActiveException();

      const saved = await users.updateStatus(userId, 'active');
      if (!saved) throw new UserNotFoundException();
      const changes = diffChanges(user, saved, ['status']);
      await this.record(trx, 'user.unban', userId, audit, { changes });
      return saved;
    });
    return this.withProviders(updated);
  }

  private record(
    trx: Knex.Transaction,
    action: AuditAction,
    userId: string,
    audit: AuditContext,
    details: Pick<NewAuditLog, 'changes' | 'reason' | 'cinemaId'> = {},
  ): Promise<void> {
    return this.auditLogs.record(trx, {
      ...audit,
      action,
      targetType: 'user',
      targetId: userId,
      ...details,
    });
  }

  private async withProviders(user: User): Promise<AdminUser> {
    const providers = await this.signInMethods.providersOf([user.id]);
    return { ...user, providers: providers.get(user.id) ?? [] };
  }
}

function isLastActiveAdmin(user: User, lockedUsers: readonly User[]): boolean {
  return (
    user.role === 'admin' &&
    user.status === 'active' &&
    !lockedUsers.some(
      ({ id, role, status }) => id !== user.id && role === 'admin' && status === 'active',
    )
  );
}
