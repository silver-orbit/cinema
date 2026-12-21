import { AppException } from '@repo/backend';

export const SHOWTIME_ERROR_HTTP_STATUS = {
  'SHOWTIME.NOT_FOUND': 404,
  'SHOWTIME.ROOM_NOT_FOUND': 404,
  'SHOWTIME.VERSION_NOT_FOUND': 404,
  'SHOWTIME.DUPLICATE_START': 409,
  'SHOWTIME.SCHEDULE_CONFLICT': 409,
  'SHOWTIME.INVALID_STATUS': 409,
  'SHOWTIME.SALES_LOCKED': 409,
  'SHOWTIME.ALREADY_STARTED': 409,
  'SHOWTIME.HAS_BOOKINGS': 409,
  'SHOWTIME.INVALID_TIME': 422,
  'SHOWTIME.INVALID_ROOM': 422,
  'SHOWTIME.INVALID_VERSION': 422,
  'SHOWTIME.FORMAT_MISMATCH': 422,
  'SHOWTIME.MISSING_PRICE': 422,
} as const;

export class ShowtimeException extends AppException {
  constructor(
    readonly code: keyof typeof SHOWTIME_ERROR_HTTP_STATUS,
    message: string,
    field?: string,
    cause?: unknown,
  ) {
    super(message, { cause, details: field ? [{ field, message, code }] : undefined });
  }
}
