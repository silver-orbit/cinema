import { AppException, type AppExceptionOptions } from '@repo/backend';

export const AUTH_ERROR_CODE = {
  INVALID_CREDENTIALS: 'AUTH.INVALID_CREDENTIALS',
  EMAIL_NOT_VERIFIED: 'AUTH.EMAIL_NOT_VERIFIED',
  ACCOUNT_BANNED: 'AUTH.ACCOUNT_BANNED',
  INVALID_REFRESH_TOKEN: 'AUTH.INVALID_REFRESH_TOKEN',
  GOOGLE_TOKEN_INVALID: 'AUTH.GOOGLE_TOKEN_INVALID',
  GOOGLE_EMAIL_NOT_VERIFIED: 'AUTH.GOOGLE_EMAIL_NOT_VERIFIED',
  OTP_INVALID: 'AUTH.OTP_INVALID',
  OTP_ATTEMPTS_EXCEEDED: 'AUTH.OTP_ATTEMPTS_EXCEEDED',
  OTP_RESEND_TOO_SOON: 'AUTH.OTP_RESEND_TOO_SOON',
  SESSION_NOT_FOUND: 'AUTH.SESSION_NOT_FOUND',
  CANNOT_REVOKE_CURRENT_SESSION: 'AUTH.CANNOT_REVOKE_CURRENT_SESSION',
  CURRENT_PASSWORD_INVALID: 'AUTH.CURRENT_PASSWORD_INVALID',
  PASSWORD_NOT_SET: 'AUTH.PASSWORD_NOT_SET',
  PASSWORD_UNCHANGED: 'AUTH.PASSWORD_UNCHANGED',
} as const;

export type AuthErrorCode = (typeof AUTH_ERROR_CODE)[keyof typeof AUTH_ERROR_CODE];

export const AUTH_ERROR_HTTP_STATUS: Record<AuthErrorCode, number> = {
  [AUTH_ERROR_CODE.INVALID_CREDENTIALS]: 401,
  [AUTH_ERROR_CODE.EMAIL_NOT_VERIFIED]: 403,
  [AUTH_ERROR_CODE.ACCOUNT_BANNED]: 403,
  [AUTH_ERROR_CODE.INVALID_REFRESH_TOKEN]: 401,
  // 422, not 401: the web treats 401 as an expired session and would try to refresh.
  [AUTH_ERROR_CODE.GOOGLE_TOKEN_INVALID]: 422,
  [AUTH_ERROR_CODE.GOOGLE_EMAIL_NOT_VERIFIED]: 422,
  [AUTH_ERROR_CODE.OTP_INVALID]: 422,
  [AUTH_ERROR_CODE.OTP_ATTEMPTS_EXCEEDED]: 422,
  [AUTH_ERROR_CODE.OTP_RESEND_TOO_SOON]: 429,
  [AUTH_ERROR_CODE.SESSION_NOT_FOUND]: 404,
  [AUTH_ERROR_CODE.CANNOT_REVOKE_CURRENT_SESSION]: 422,
  // 422, not 401: the user is authenticated, only the current password check failed.
  [AUTH_ERROR_CODE.CURRENT_PASSWORD_INVALID]: 422,
  [AUTH_ERROR_CODE.PASSWORD_NOT_SET]: 422,
  [AUTH_ERROR_CODE.PASSWORD_UNCHANGED]: 422,
};

/** One error for both, so it does not reveal which emails exist. */
export class InvalidCredentialsException extends AppException {
  readonly code = AUTH_ERROR_CODE.INVALID_CREDENTIALS;

  constructor({ message = 'Invalid email or password', ...options }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

/** The web sends the user to the OTP page on this code. */
export class EmailNotVerifiedException extends AppException {
  readonly code = AUTH_ERROR_CODE.EMAIL_NOT_VERIFIED;

  constructor({ message = 'Email is not verified', ...options }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

export class AccountBannedException extends AppException {
  readonly code = AUTH_ERROR_CODE.ACCOUNT_BANNED;

  constructor({ message = 'Account is banned', ...options }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

export class InvalidRefreshTokenException extends AppException {
  readonly code = AUTH_ERROR_CODE.INVALID_REFRESH_TOKEN;

  constructor({ message = 'Invalid refresh token', ...options }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

/** Bad signature, wrong issuer or audience, expired, or malformed. */
export class GoogleTokenInvalidException extends AppException {
  readonly code = AUTH_ERROR_CODE.GOOGLE_TOKEN_INVALID;

  constructor({ message = 'Invalid Google credential', ...options }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

export class GoogleEmailNotVerifiedException extends AppException {
  readonly code = AUTH_ERROR_CODE.GOOGLE_EMAIL_NOT_VERIFIED;

  constructor({ message = 'Google email is not verified', ...options }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

/** Covers wrong, expired, already used, or missing codes to avoid leaking state. */
export class OtpInvalidException extends AppException {
  readonly code = AUTH_ERROR_CODE.OTP_INVALID;

  constructor({
    message = 'Invalid or expired verification code',
    ...options
  }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

export class OtpAttemptsExceededException extends AppException {
  readonly code = AUTH_ERROR_CODE.OTP_ATTEMPTS_EXCEEDED;

  constructor({
    message = 'Too many invalid verification attempts',
    ...options
  }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

export class OtpResendTooSoonException extends AppException {
  readonly code = AUTH_ERROR_CODE.OTP_RESEND_TOO_SOON;

  constructor({
    message = 'Please wait before requesting a new verification code',
    ...options
  }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

export class SessionNotFoundException extends AppException {
  readonly code = AUTH_ERROR_CODE.SESSION_NOT_FOUND;

  constructor({ message = 'Session not found', ...options }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

export class CannotRevokeCurrentSessionException extends AppException {
  readonly code = AUTH_ERROR_CODE.CANNOT_REVOKE_CURRENT_SESSION;

  constructor({
    message = 'Cannot revoke the current session; use logout instead',
    ...options
  }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

export class CurrentPasswordInvalidException extends AppException {
  readonly code = AUTH_ERROR_CODE.CURRENT_PASSWORD_INVALID;

  constructor({ message = 'Current password is incorrect', ...options }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

export class PasswordNotSetException extends AppException {
  readonly code = AUTH_ERROR_CODE.PASSWORD_NOT_SET;

  constructor({
    message = 'No password is set for this account; use forgot password to set one',
    ...options
  }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

export class PasswordUnchangedException extends AppException {
  readonly code = AUTH_ERROR_CODE.PASSWORD_UNCHANGED;

  constructor({
    message = 'New password must be different from the current password',
    ...options
  }: AppExceptionOptions = {}) {
    super(message, options);
  }
}
