import { AppException, type AppExceptionOptions } from '@repo/backend';

export const USER_ERROR_CODE = {
  NOT_FOUND: 'USER.NOT_FOUND',
  EMAIL_TAKEN: 'USER.EMAIL_TAKEN',
  EMAIL_UNCHANGED: 'USER.EMAIL_UNCHANGED',
} as const;

export type UserErrorCode = (typeof USER_ERROR_CODE)[keyof typeof USER_ERROR_CODE];

export const USER_ERROR_HTTP_STATUS: Record<UserErrorCode, number> = {
  [USER_ERROR_CODE.NOT_FOUND]: 404,
  [USER_ERROR_CODE.EMAIL_TAKEN]: 409,
  [USER_ERROR_CODE.EMAIL_UNCHANGED]: 422,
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

export class UserEmailUnchangedException extends AppException {
  readonly code = USER_ERROR_CODE.EMAIL_UNCHANGED;

  constructor({
    message = 'New email must be different from the current email',
    ...options
  }: AppExceptionOptions = {}) {
    super(message, options);
  }
}
