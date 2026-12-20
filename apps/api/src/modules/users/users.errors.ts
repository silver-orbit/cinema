import { AppException, type AppExceptionOptions } from '@repo/backend';

export const USER_ERROR_CODE = {
  NOT_FOUND: 'USER.NOT_FOUND',
  INVALID_CINEMA: 'USER.INVALID_CINEMA',
  CINEMA_NOT_FOUND: 'USER.CINEMA_NOT_FOUND',
  EMAIL_TAKEN: 'USER.EMAIL_TAKEN',
  EMAIL_UNCHANGED: 'USER.EMAIL_UNCHANGED',
  CANNOT_CHANGE_OWN_ROLE: 'USER.CANNOT_CHANGE_OWN_ROLE',
  CANNOT_BAN_SELF: 'USER.CANNOT_BAN_SELF',
  ALREADY_BANNED: 'USER.ALREADY_BANNED',
  ALREADY_ACTIVE: 'USER.ALREADY_ACTIVE',
  LAST_ADMIN: 'USER.LAST_ADMIN',
} as const;

export type UserErrorCode = (typeof USER_ERROR_CODE)[keyof typeof USER_ERROR_CODE];

export const USER_ERROR_HTTP_STATUS: Record<UserErrorCode, number> = {
  [USER_ERROR_CODE.NOT_FOUND]: 404,
  [USER_ERROR_CODE.INVALID_CINEMA]: 422,
  [USER_ERROR_CODE.CINEMA_NOT_FOUND]: 404,
  [USER_ERROR_CODE.EMAIL_TAKEN]: 409,
  [USER_ERROR_CODE.EMAIL_UNCHANGED]: 422,
  [USER_ERROR_CODE.CANNOT_CHANGE_OWN_ROLE]: 422,
  [USER_ERROR_CODE.CANNOT_BAN_SELF]: 422,
  [USER_ERROR_CODE.ALREADY_BANNED]: 409,
  [USER_ERROR_CODE.ALREADY_ACTIVE]: 409,
  [USER_ERROR_CODE.LAST_ADMIN]: 422,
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

export class CannotChangeOwnRoleException extends AppException {
  readonly code = USER_ERROR_CODE.CANNOT_CHANGE_OWN_ROLE;

  constructor({
    message = 'You cannot change your own role',
    ...options
  }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

/** The system must keep at least one active admin. */
export class LastAdminException extends AppException {
  readonly code = USER_ERROR_CODE.LAST_ADMIN;

  constructor({ message = 'This is the last active admin', ...options }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

export class CannotBanSelfException extends AppException {
  readonly code = USER_ERROR_CODE.CANNOT_BAN_SELF;

  constructor({ message = 'You cannot ban yourself', ...options }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

export class UserAlreadyBannedException extends AppException {
  readonly code = USER_ERROR_CODE.ALREADY_BANNED;

  constructor({ message = 'User is already banned', ...options }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

export class UserAlreadyActiveException extends AppException {
  readonly code = USER_ERROR_CODE.ALREADY_ACTIVE;

  constructor({ message = 'User is already active', ...options }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

export class InvalidCinemaException extends AppException {
  readonly code = USER_ERROR_CODE.INVALID_CINEMA;
  constructor() {
    super('The cinema assignment is incompatible with the role');
  }
}

export class AssignmentCinemaNotFoundException extends AppException {
  readonly code = USER_ERROR_CODE.CINEMA_NOT_FOUND;
  constructor() {
    super('Cinema not found or closed');
  }
}
