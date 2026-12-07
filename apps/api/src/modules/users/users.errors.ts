import { AppException, type AppExceptionOptions } from '@repo/backend';

export const USER_ERROR_CODE = {
  NOT_FOUND: 'USER.NOT_FOUND',
  EMAIL_TAKEN: 'USER.EMAIL_TAKEN',
} as const;

export type UserErrorCode = (typeof USER_ERROR_CODE)[keyof typeof USER_ERROR_CODE];

export const USER_ERROR_HTTP_STATUS: Record<UserErrorCode, number> = {
  [USER_ERROR_CODE.NOT_FOUND]: 404,
  [USER_ERROR_CODE.EMAIL_TAKEN]: 409,
};

export class UserNotFoundException extends AppException {
  readonly code = USER_ERROR_CODE.NOT_FOUND;

  constructor({ message = 'User not found', ...options }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

export class UserEmailTakenException extends AppException {
  readonly code = USER_ERROR_CODE.EMAIL_TAKEN;

  constructor({ message = 'Email is already registered', ...options }: AppExceptionOptions = {}) {
    super(message, options);
  }
}
