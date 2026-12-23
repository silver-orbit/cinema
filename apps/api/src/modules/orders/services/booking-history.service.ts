import { toOffset, type PageQuery } from '@/common/requests';
import type { Db } from '@repo/backend/database';
import type { OrderTickets as IssuedTickets, Page, TicketAction } from '@repo/contracts';
import type { Order } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import { OrderNotFoundException } from '../orders.errors';
import { checkoutBill, effectiveStatus } from './order.policy';
import type { OrderTicketsService } from './order-tickets.service';

const READ_ONLY = { isolationLevel: 'repeatable read', readOnly: true } as const;

export type BookingSummaryResult = Pick<
  Order,
  | 'id'
  | 'bookingCode'
  | 'version'
  | 'totalAmount'
  | 'expiresAt'
  | 'createdAt'
  | 'showtimeId'
  | 'cinemaName'
  | 'roomName'
  | 'movieTitle'
  | 'startAt'
> & { status: ReturnType<typeof effectiveStatus> };

export type BookingDetailResult = ReturnType<typeof checkoutBill> & {
  createdAt: Date;
  paidAt: Date | null;
  tickets: IssuedTickets;
  availableActions: TicketAction[];
};

/** What a signed-in customer can do with tickets that were issued to their own order. */
export function ticketActions(tickets: IssuedTickets): TicketAction[] {
  return tickets.ticketsIssuedAt ? ['view_tickets', 'resend_tickets'] : [];
}

/**
 * Booking history of a signed-in customer (#225). Only orders whose user_id is the caller are read,
 * so guest orders are never merged by email. Reading never extends, expires or re-links an order.
 */
export class BookingHistoryService {
  constructor(
    private readonly db: Db,
    private readonly orders: OrdersRepository,
    private readonly tickets: OrderTicketsService,
  ) {}

  list(
    userId: string,
    query: PageQuery,
  ): Promise<Page<BookingSummaryResult> & { evaluatedAt: Date }> {
    return this.db.transaction(async (trx) => {
      const repo = this.orders.with(trx);
      const now = await repo.now();
      const { rows, total } = await repo.listForUser(userId, toOffset(query));
      return {
        items: rows.map((order) => ({ ...order, status: effectiveStatus(order, now) })),
        page: query.page,
        limit: query.limit,
        total,
        evaluatedAt: now,
      };
    }, READ_ONLY);
  }

  get(userId: string, id: string): Promise<BookingDetailResult> {
    return this.db.transaction(async (trx) => {
      const repo = this.orders.with(trx);
      const order = await repo.findOwned(id, { userId, guestSessionHash: null });
      if (!order) throw new OrderNotFoundException();
      const now = await repo.now();
      const tickets = await this.tickets.read(trx, order);
      return {
        ...checkoutBill(order, now),
        createdAt: order.createdAt,
        paidAt: order.paidAt,
        tickets,
        availableActions: ticketActions(tickets),
      };
    }, READ_ONLY);
  }
}
