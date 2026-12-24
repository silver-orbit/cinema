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
