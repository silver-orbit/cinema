import { AppException } from '@repo/backend';

export const COMBO_ERROR_CODE = {
  NOT_FOUND: 'COMBO.NOT_FOUND',
  CODE_TAKEN: 'COMBO.CODE_TAKEN',
  IN_USE: 'COMBO.IN_USE',
  CINEMA_CLOSED: 'COMBO.CINEMA_CLOSED',
} as const;

export type ComboErrorCode = (typeof COMBO_ERROR_CODE)[keyof typeof COMBO_ERROR_CODE];

export const COMBO_ERROR_HTTP_STATUS: Record<ComboErrorCode, number> = {
  [COMBO_ERROR_CODE.NOT_FOUND]: 404,
  [COMBO_ERROR_CODE.CODE_TAKEN]: 409,
  [COMBO_ERROR_CODE.IN_USE]: 409,
  [COMBO_ERROR_CODE.CINEMA_CLOSED]: 422,
};

export class ComboException extends AppException {
  constructor(
    readonly code: ComboErrorCode,
    message: string,
    field?: string,
    cause?: unknown,
  ) {
    super(message, { details: field ? [{ field, message, code }] : undefined, cause });
  }
}
