import { AppException } from '@repo/backend';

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
