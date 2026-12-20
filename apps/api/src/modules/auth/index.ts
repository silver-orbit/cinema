export {
  createAuthModule,
  createAuthOtp,
  type AuthModule,
  type AuthModuleDeps,
  type AuthModuleFactory,
} from './auth.module';
export { REFRESH_COOKIE } from './http/refresh-cookie';
export type { AuthProvider, SessionRevokedReason } from './model/auth.model';
export type { AuthUsers } from './services/auth.ports';
export type { AccessScopes, UserScope } from './services/check-access';
export { OTP_TTL_MINUTES } from './services/otp.service';
export type { AuthMailer, AuthOtp } from './services/registration.service';
