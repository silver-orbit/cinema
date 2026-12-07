import { AppException, type AppExceptionOptions } from '@repo/backend';

export const AUTH_ERROR_CODE = {
  INVALID_CREDENTIALS: 'AUTH.INVALID_CREDENTIALS',
  EMAIL_NOT_VERIFIED: 'AUTH.EMAIL_NOT_VERIFIED',
  ACCOUNT_BANNED: 'AUTH.ACCOUNT_BANNED',
  INVALID_REFRESH_TOKEN: 'AUTH.INVALID_REFRESH_TOKEN',
} as const;

export type AuthErrorCode = (typeof AUTH_ERROR_CODE)[keyof typeof AUTH_ERROR_CODE];

export const AUTH_ERROR_HTTP_STATUS: Record<AuthErrorCode, number> = {
  [AUTH_ERROR_CODE.INVALID_CREDENTIALS]: 401,
  [AUTH_ERROR_CODE.EMAIL_NOT_VERIFIED]: 403,
  [AUTH_ERROR_CODE.ACCOUNT_BANNED]: 403,
  [AUTH_ERROR_CODE.INVALID_REFRESH_TOKEN]: 401,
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
