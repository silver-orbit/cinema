import type { Db } from '@repo/backend/database';
import type { RouteGroup } from '@/common/http';
import { AdminUsersController } from './http/admin-users.controller';
import { adminUsersRoutes } from './http/admin-users.routes';
import { MeController } from './http/me.controller';
import { meRoutes } from './http/me.routes';
import { UsersRepository } from './model/users.repository';
import {
  EmailChangeService,
  type EmailChangeMailer,
  type EmailChangeOtp,
} from './services/email-change.service';
import { ProfileService } from './services/profile.service';
import type { SignInMethods } from './services/sign-in-methods';
import { UsersService } from './services/users.service';

export type UsersModule = {
  /** `/users`: admins manage other people's accounts. */
  adminRoutes: RouteGroup;
  /** `/me`: the signed-in user's own profile. */
  meRoutes: RouteGroup;
  repository: UsersRepository;
};

export type UsersModuleDeps = {
  otp: EmailChangeOtp;
  mailer: EmailChangeMailer;
  signInMethods: SignInMethods;
};

export function createUsersModule(
  db: Db,
  { otp, mailer, signInMethods }: UsersModuleDeps,
): UsersModule {
  const repository = new UsersRepository(db);
  const admin = new AdminUsersController(new UsersService(repository, signInMethods));
  const profiles = new ProfileService(repository);
  const emailChanges = new EmailChangeService(db, repository, otp, mailer);
  const me = new MeController(profiles, emailChanges);

  return { adminRoutes: adminUsersRoutes(admin), meRoutes: meRoutes(me), repository };
}
