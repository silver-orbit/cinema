import { AppException } from '@repo/backend';

export const TICKET_ERROR_HTTP_STATUS = {
  'TICKET.NOT_FOUND': 404,
  'TICKET.ALREADY_USED': 409,
  'TICKET.CANCELLED': 409,
  'TICKET.WRONG_SHOWTIME': 422,
  'TICKET.OUTSIDE_CHECK_IN_WINDOW': 422,
} as const;
export type TicketErrorCode = keyof typeof TICKET_ERROR_HTTP_STATUS;

export class TicketException extends AppException {
  constructor(
    readonly code: TicketErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Not an HTTP error: thrown inside the payment transaction so it rolls back instead of
 * leaving a paid order with part of its tickets.
 */
export class TicketIssuanceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TicketIssuanceError';
  }
}
