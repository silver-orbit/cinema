import { TooManyRequestsException } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { HistoryScope } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import { OrderException, OrderNotFoundException } from '../orders.errors';
import { ticketActions } from './booking-history.service';
import type { OrderTicketsService } from './order-tickets.service';
import type { OrderTicketDelivery } from './orders.ports';

/** At most this many resends per order in the window; retries with the same key are free. */
export const RESEND_LIMIT = 3;
export const RESEND_WINDOW_SECONDS = 15 * 60;

/**
 * Resends the issued tickets of an order to the email saved on it (#254). The caller proves access
 * with a customer session or a verified guest lookup; the recipient never comes from the request.
 * Each resend the customer asks for has its own key. Retrying with the same key returns the same
 * request, and Delivery sends it once with the codes already issued.
 */
export class TicketResendService {
  constructor(
    private readonly db: Db,
    private readonly orders: OrdersRepository,
    private readonly tickets: OrderTicketsService,
    private readonly delivery: OrderTicketDelivery,
  ) {}

  resend(scope: HistoryScope, orderId: string, key: string): Promise<{ requestId: string }> {
    return this.db.transaction(async (trx) => {
      const repo = this.orders.with(trx);
      const order = await repo.lockInScope(scope, orderId);
      if (!order) throw new OrderNotFoundException();

      const previous = await this.replay(trx, orderId, key);
      if (previous) return previous;

      const tickets = await this.tickets.read(trx, order);
      if (!ticketActions(tickets).includes('resend_tickets'))
        throw new OrderException('ORDER.TICKETS_NOT_ISSUED', 'This order has no tickets to send');

      const recent = await this.delivery.recentResends(trx, orderId, RESEND_WINDOW_SECONDS);
      if (recent.count >= RESEND_LIMIT) {
        const now = await repo.now();
        const freeAt = (recent.oldestAt ?? now).getTime() + RESEND_WINDOW_SECONDS * 1000;
        throw new TooManyRequestsException({
          message: 'Tickets were resent too often; try again later',
          retryAfterSeconds: Math.max(1, Math.ceil((freeAt - now.getTime()) / 1000)),
        });
      }

      const requestId = await this.delivery.enqueueResend(trx, orderId, key);
      if (requestId) return { requestId };
      // Another order took the key between the read and the insert.
      return (await this.replay(trx, orderId, key)) ?? conflict();
    });
  }

  /** The same key for the same order returns the saved request; any other use is a conflict. */
  private async replay(trx: Knex.Transaction, orderId: string, key: string) {
    const saved = await this.delivery.findRequest(trx, key);
    if (!saved) return undefined;
    if (saved.orderId !== orderId || saved.kind !== 'resend') return conflict();
    return { requestId: saved.id };
  }
}

function conflict(): never {
  throw new OrderException('ORDER.IDEMPOTENCY_CONFLICT', 'This key was used with another request');
}
