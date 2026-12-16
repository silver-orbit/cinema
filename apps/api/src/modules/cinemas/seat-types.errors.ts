import { AppException } from '@repo/backend';

export const SEAT_TYPE_ERROR_CODE = {
  NOT_FOUND: 'SEAT_TYPE.NOT_FOUND',
  CODE_TAKEN: 'SEAT_TYPE.CODE_TAKEN',
  IN_USE: 'SEAT_TYPE.IN_USE',
} as const;

export type SeatTypeErrorCode = (typeof SEAT_TYPE_ERROR_CODE)[keyof typeof SEAT_TYPE_ERROR_CODE];

export const SEAT_TYPE_ERROR_HTTP_STATUS: Record<SeatTypeErrorCode, number> = {
  [SEAT_TYPE_ERROR_CODE.NOT_FOUND]: 404,
  [SEAT_TYPE_ERROR_CODE.CODE_TAKEN]: 409,
  [SEAT_TYPE_ERROR_CODE.IN_USE]: 409,
};

export class SeatTypeException extends AppException {
  constructor(
    readonly code: SeatTypeErrorCode,
    message: string,
    field?: string,
    cause?: unknown,
  ) {
    super(message, { details: field ? [{ field, message, code }] : undefined, cause });
  }
}
