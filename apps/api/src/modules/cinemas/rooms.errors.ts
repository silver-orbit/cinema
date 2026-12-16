import { AppException } from '@repo/backend';

export const ROOM_ERROR_CODE = {
  NOT_FOUND: 'ROOM.NOT_FOUND',
  CODE_TAKEN: 'ROOM.CODE_TAKEN',
  IN_USE: 'ROOM.IN_USE',
  SCHEDULED: 'ROOM.SCHEDULED',
  CLOSED: 'ROOM.CLOSED',
  INVALID_STATUS_TRANSITION: 'ROOM.INVALID_STATUS_TRANSITION',
  NOT_DRAFT: 'ROOM.NOT_DRAFT',
  NO_PUBLISHED_LAYOUT: 'ROOM.NO_PUBLISHED_LAYOUT',
  EMPTY_LAYOUT: 'ROOM.EMPTY_LAYOUT',
} as const;

export type RoomErrorCode = (typeof ROOM_ERROR_CODE)[keyof typeof ROOM_ERROR_CODE];

export const ROOM_ERROR_HTTP_STATUS: Record<RoomErrorCode, number> = {
  [ROOM_ERROR_CODE.NOT_FOUND]: 404,
  [ROOM_ERROR_CODE.CODE_TAKEN]: 409,
  [ROOM_ERROR_CODE.IN_USE]: 409,
  [ROOM_ERROR_CODE.SCHEDULED]: 409,
  [ROOM_ERROR_CODE.CLOSED]: 422,
  [ROOM_ERROR_CODE.INVALID_STATUS_TRANSITION]: 422,
  [ROOM_ERROR_CODE.NOT_DRAFT]: 422,
  [ROOM_ERROR_CODE.NO_PUBLISHED_LAYOUT]: 422,
  [ROOM_ERROR_CODE.EMPTY_LAYOUT]: 422,
};

export class RoomException extends AppException {
  constructor(
    readonly code: RoomErrorCode,
    message: string,
    field?: string,
    cause?: unknown,
  ) {
    super(message, { details: field ? [{ field, message, code }] : undefined, cause });
  }
}
