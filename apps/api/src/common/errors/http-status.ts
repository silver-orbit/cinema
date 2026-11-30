import { COMMON_ERROR_HTTP_STATUS } from '@repo/backend';

/** HTTP status of each module error code. Modules add their codes here. */
export const MODULE_ERROR_HTTP_STATUS: Record<string, number> = {};

export const ERROR_CODE_HTTP_STATUS = {
  ...COMMON_ERROR_HTTP_STATUS,
  ...MODULE_ERROR_HTTP_STATUS,
};
