import type { Db } from '@repo/backend/database';
import type { RouteGroup } from '@/common/http';
import type { AuditLogsService } from '@/modules/audit-logs';
import { AdminUsersController } from './http/admin-users.controller';
import { adminUsersRoutes } from './http/admin-users.routes';
import { MeController } from './http/me.controller';
import { meRoutes } from './http/me.routes';
import { UsersRepository } from './model/users.repository';
import type { AssignmentCinemas } from './services/assignment-cinemas';
import {
  EmailChangeService,
  type EmailChangeMailer,
  type EmailChangeOtp,
} from './services/email-change.service';
import type { PasswordCredentials } from './services/password-credentials';
import { ProfileService } from './services/profile.service';
import type { SignInMethods } from './services/sign-in-methods';
import { UserAdminService } from './services/user-admin.service';
import type { UserSessions } from './services/user-sessions';
import { UsersService } from './services/users.service';

export type UsersModule = {
  /** `/users`: admins manage other people's accounts. */
  adminRoutes: RouteGroup;
  /** `/me`: the signed-in user's own profile. */
  meRoutes: RouteGroup;
};

export type UsersModuleDeps = {
  cinemas: AssignmentCinemas;
  /** Comes from the auth module, which owns `auth_identities`. */
  signInMethods: SignInMethods;
  /** Comes from the auth module, which owns `auth_sessions`. */
  sessions: UserSessions;
  /** Comes from the auth module, which owns `auth_identities`. */
  passwords: PasswordCredentials;
  auditLogs: Pick<AuditLogsService, 'record'>;
  otp: EmailChangeOtp;
  mailer: EmailChangeMailer;
};

export function createUsersModule(
  db: Db,
  { cinemas, signInMethods, sessions, passwords, auditLogs, otp, mailer }: UsersModuleDeps,
): UsersModule {
  const repository = new UsersRepository(db);
  const admin = new AdminUsersController(
    new UsersService(repository, signInMethods),
    new UserAdminService(db, repository, signInMethods, sessions, passwords, auditLogs, cinemas),
  );
  const profiles = new ProfileService(repository);
  const emailChanges = new EmailChangeService(db, repository, otp, mailer);
  const me = new MeController(profiles, emailChanges);

  return { adminRoutes: adminUsersRoutes(admin), meRoutes: meRoutes(me) };
}
