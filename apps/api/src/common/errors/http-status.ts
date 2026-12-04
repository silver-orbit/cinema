import { USER_ERROR_CODE, type UserErrorCode } from '@/modules/users/users.errors';
import { COMMON_ERROR_HTTP_STATUS } from '@repo/backend';

export const MODULE_ERROR_HTTP_STATUS: Record<UserErrorCode, number> = {
  [USER_ERROR_CODE.NOT_FOUND]: 404,
  [USER_ERROR_CODE.EMAIL_TAKEN]: 409,
};

export const ERROR_CODE_HTTP_STATUS = {
  ...COMMON_ERROR_HTTP_STATUS,
  ...MODULE_ERROR_HTTP_STATUS,
};
