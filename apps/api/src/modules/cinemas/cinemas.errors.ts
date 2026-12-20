import { AppException } from '@repo/backend';

export const CINEMA_ERROR_HTTP_STATUS = {
  'CINEMA.NOT_FOUND': 404,
  'CINEMA.SLUG_TAKEN': 409,
  'CINEMA.IN_USE': 409,
  'CINEMA.SCHEDULED': 409,
  'CINEMA.CLOSED': 422,
  'CINEMA.INVALID_STATUS_TRANSITION': 422,
  'CINEMA.NOT_DRAFT': 422,
} as const;
export type CinemaErrorCode = keyof typeof CINEMA_ERROR_HTTP_STATUS;

export class CinemaException extends AppException {
  constructor(
    readonly code: CinemaErrorCode,
    message: string,
    field?: string,
    cause?: unknown,
  ) {
    super(message, { details: field ? [{ field, message, code }] : undefined, cause });
  }
}

export const ROOM_ERROR_HTTP_STATUS = {
  'ROOM.NOT_FOUND': 404,
  'ROOM.CODE_TAKEN': 409,
  'ROOM.IN_USE': 409,
  'ROOM.SCHEDULED': 409,
  'ROOM.CLOSED': 422,
  'ROOM.INVALID_STATUS_TRANSITION': 422,
  'ROOM.NOT_DRAFT': 422,
  'ROOM.NO_PUBLISHED_LAYOUT': 422,
  'ROOM.EMPTY_LAYOUT': 422,
} as const;
export type RoomErrorCode = keyof typeof ROOM_ERROR_HTTP_STATUS;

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

export const LAYOUT_ERROR_HTTP_STATUS = {
  'LAYOUT.NOT_FOUND': 404,
  'LAYOUT.ROOM_NOT_FOUND': 404,
  'LAYOUT.DRAFT_NOT_FOUND': 404,
  'LAYOUT.DRAFT_EXISTS': 409,
  'LAYOUT.CHANGED': 409,
  'LAYOUT.INVALID_GRID': 422,
  'LAYOUT.CLOSED': 409,
  'LAYOUT.INVALID_SEAT': 422,
  'LAYOUT.EMPTY': 422,
} as const;

export type LayoutErrorCode = keyof typeof LAYOUT_ERROR_HTTP_STATUS;

export class LayoutException extends AppException {
  constructor(
    readonly code: LayoutErrorCode,
    message: string,
    field?: string,
    cause?: unknown,
  ) {
    super(message, {
      details: field ? [{ field, message, code }] : undefined,
      cause,
    });
  }
}

export const SEAT_ERROR_HTTP_STATUS = {
  'SEAT.NOT_FOUND': 404,
  'SEAT.SHOWTIME_NOT_FOUND': 404,
  'SEAT.CLOSED': 409,
  'SEAT.IN_USE': 409,
  'SEAT.MISSING_PRICE': 409,
} as const;

export type SeatErrorCode = keyof typeof SEAT_ERROR_HTTP_STATUS;

export class SeatException extends AppException {
  constructor(
    readonly code: SeatErrorCode,
    message: string,
    field?: string,
    cause?: unknown,
  ) {
    super(message, {
      details: field ? [{ field, message, code }] : undefined,
      cause,
    });
  }
}

export const SEAT_TYPE_ERROR_HTTP_STATUS = {
  'SEAT_TYPE.NOT_FOUND': 404,
  'SEAT_TYPE.CODE_TAKEN': 409,
  'SEAT_TYPE.IN_USE': 409,
} as const;
export type SeatTypeErrorCode = keyof typeof SEAT_TYPE_ERROR_HTTP_STATUS;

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
