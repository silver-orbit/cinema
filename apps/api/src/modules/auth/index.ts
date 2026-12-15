export {
  createAuthModule,
  createCheckAccess,
  type AuthModule,
  type AuthModuleOptions,
} from './auth.module';
export type { AuthService, SignInResult } from './services/auth.service';
export type { AuthEmailInput, AuthMailer, AuthOtp } from './services/registration.service';
export {
  OTP_CODE_LENGTH,
  OTP_CODE_PATTERN,
  OTP_COOLDOWN_SECONDS,
  OTP_MAX_ATTEMPTS,
  OTP_TTL_MINUTES,
  OTP_TTL_SECONDS,
  OtpService,
  type IssueOtpInput,
  type VerifyOtpInput,
} from './services/otp.service';
export type { AuthProvider, SessionRevokedReason } from './model/auth.model';
export { OTP_PURPOSES, type OtpPurpose, type OtpStore } from './model/otp.model';
export { RedisOtpStore } from './model/redis-otp.store';
export { SignInMethodsReader } from './model/sign-in-methods.reader';
export { REFRESH_COOKIE } from './http/refresh-cookie';
export type { AccessScopes, UserScope } from './services/check-access';
