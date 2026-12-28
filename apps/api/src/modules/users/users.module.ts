import type { RouteGroup } from '@/common/http';
import type { AuditActors, AuditWriter } from '@/modules/audit-logs';
import type { AccessScopes, AuthUsers } from '@/modules/auth';
import type { CinemaEmployees } from '@/modules/cinemas';
import type { OrderStaff } from '@/modules/orders';
import type { ReconciliationStaff } from '@/modules/reconciliations';
import type { RefundStaff } from '@/modules/refunds';
import type { TicketStaff } from '@/modules/tickets';
import type { Db } from '@repo/backend/database';
import { AdminUsersController } from './http/admin-users.controller';
import { adminUsersRoutes } from './http/admin-users.routes';
import { MeController } from './http/me.controller';
import { meRoutes } from './http/me.routes';
import { AccessScopesReader } from './model/access-scopes.reader';
import { AuditActorsReader } from './model/audit-actors.reader';
import { CinemaEmployeesReader } from './model/cinema-employees.reader';
import { StaffNamesReader } from './model/staff-names.reader';
import { UsersRepository } from './model/users.repository';
import {
  EmailChangeService,
  type EmailChangeMailer,
  type EmailChangeOtp,
} from './services/email-change.service';
import { ProfileService } from './services/profile.service';
import { UserAdminService } from './services/user-admin.service';
import type {
  AssignmentCinemas,
  PasswordCredentials,
  SignInMethods,
  UserSessions,
} from './services/users.ports';
import { UsersService } from './services/users.service';

export type UsersModuleDeps = {
  cinemas: AssignmentCinemas;
  /** Comes from the auth module, which owns `auth_identities`. */
  signInMethods: SignInMethods;
  /** Comes from the auth module, which owns `auth_sessions`. */
  sessions: UserSessions;
  /** Comes from the auth module, which owns `auth_identities`. */
  passwords: PasswordCredentials;
  auditLogs: AuditWriter;
  otp: EmailChangeOtp;
  mailer: EmailChangeMailer;
};

export type UsersModule = { routes: RouteGroup[] };

export type UsersModuleFactory = {
  accounts: AuthUsers;
  scopes: AccessScopes;
  actors: AuditActors;
  employees: CinemaEmployees;
  staffNames: TicketStaff & OrderStaff & RefundStaff & ReconciliationStaff;
  wire(deps: UsersModuleDeps): UsersModule;
};

export function createUsersModule(db: Db): UsersModuleFactory {
  const repository = new UsersRepository(db);
  return {
    accounts: repository,
    scopes: new AccessScopesReader(db),
    actors: new AuditActorsReader(db),
    employees: new CinemaEmployeesReader(),
    staffNames: new StaffNamesReader(),
    wire({
      cinemas,
      signInMethods,
      sessions,
      passwords,
      auditLogs,
      otp,
      mailer,
    }: UsersModuleDeps): UsersModule {
      const admin = new AdminUsersController(
        new UsersService(repository, signInMethods),
        new UserAdminService(
          db,
          repository,
          signInMethods,
          sessions,
          passwords,
          auditLogs,
          cinemas,
        ),
      );
      const profiles = new ProfileService(repository);
      const emailChanges = new EmailChangeService(db, repository, otp, mailer);
      const me = new MeController(profiles, emailChanges);

      return { routes: [adminUsersRoutes(admin), meRoutes(me)] };
    },
  };
}
