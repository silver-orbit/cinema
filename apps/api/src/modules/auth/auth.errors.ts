import { AppException, type AppExceptionOptions } from '@repo/backend';

export const AUTH_ERROR_CODE = {
  INVALID_CREDENTIALS: 'AUTH.INVALID_CREDENTIALS',
  EMAIL_NOT_VERIFIED: 'AUTH.EMAIL_NOT_VERIFIED',
  ACCOUNT_BANNED: 'AUTH.ACCOUNT_BANNED',
  INVALID_REFRESH_TOKEN: 'AUTH.INVALID_REFRESH_TOKEN',
  GOOGLE_TOKEN_INVALID: 'AUTH.GOOGLE_TOKEN_INVALID',
  GOOGLE_EMAIL_NOT_VERIFIED: 'AUTH.GOOGLE_EMAIL_NOT_VERIFIED',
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
