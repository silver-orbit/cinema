export { createUsersModule, type UsersModule, type UsersModuleDeps } from './users.module';
export type { User } from './model/users.model';
export { UsersRepository } from './model/users.repository';
export type { EmailChangeMailer, EmailChangeOtp } from './services/email-change.service';
export type { SignInMethods } from './services/sign-in-methods';
export { UserEmailTakenException } from './users.errors';
