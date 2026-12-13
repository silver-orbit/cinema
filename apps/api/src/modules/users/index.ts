export { createUsersModule, type UsersModule, type UsersModuleDeps } from './users.module';
export type { User } from './model/users.model';
export { AuditActorsReader } from './model/audit-actors.reader';
export { UsersRepository } from './model/users.repository';
export type { EmailChangeMailer, EmailChangeOtp } from './services/email-change.service';
export type { PasswordCredentials } from './services/password-credentials';
export type { UserSessions } from './services/user-sessions';
export type { SignInMethods } from './services/sign-in-methods';
export { UserEmailTakenException } from './users.errors';
