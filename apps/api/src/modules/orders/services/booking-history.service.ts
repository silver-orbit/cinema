import { toOffset, type PageQuery } from '@/common/requests';
import type { Db } from '@repo/backend/database';
import type { OrderTickets as IssuedTickets, Page, TicketAction } from '@repo/contracts';
import type { HistoryScope, Order } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import { OrderNotFoundException } from '../orders.errors';
import { cancellationStatus } from './cancellation.policy';
import { checkoutBill, effectiveStatus } from './order.policy';
import type { OrderTicketsService } from './order-tickets.service';
import type { OrderRefund, OrderRefunds } from './orders.ports';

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

export type BookingPageResult = Page<BookingSummaryResult> & { evaluatedAt: Date };

export type BookingDetailResult = ReturnType<typeof checkoutBill> & {
  createdAt: Date;
  paidAt: Date | null;
  tickets: IssuedTickets;
  availableActions: TicketAction[];
  cancellation: ReturnType<typeof cancellationStatus>;
  refunds: OrderRefund[];
};

/**
 * What the owner (customer or verified guest email) can do once every seat has its ticket.
 * Resending stops when every ticket has been used.
 */
export function ticketActions(tickets: IssuedTickets): TicketAction[] {
  if (!tickets.ticketsIssuedAt) return [];
  return tickets.tickets.some((ticket) => ticket.status === 'issued')
    ? ['view_tickets', 'resend_tickets']
    : ['view_tickets'];
}

/**
 * Order history for a signed-in customer (#225) or a guest email verified by OTP (#224).
 * The scope decides which rows are visible, so a customer never sees guest orders with the same
 * email and a guest never sees customer orders. Reading never extends, expires or re-links an order.
 */
export class BookingHistoryService {
  constructor(
    private readonly db: Db,
    private readonly orders: OrdersRepository,
    private readonly tickets: OrderTicketsService,
    private readonly refunds: OrderRefunds,
  ) {}

  list(scope: HistoryScope, query: PageQuery): Promise<BookingPageResult> {
    return this.db.transaction(async (trx) => {
      const repo = this.orders.with(trx);
      const now = await repo.now();
      const { rows, total } = await repo.listInScope(scope, toOffset(query));
      return {
        items: rows.map((order) => ({ ...order, status: effectiveStatus(order, now) })),
        page: query.page,
        limit: query.limit,
        total,
        evaluatedAt: now,
      };
    }, READ_ONLY);
  }

  get(scope: HistoryScope, id: string): Promise<BookingDetailResult> {
    return this.db.transaction(async (trx) => {
      const repo = this.orders.with(trx);
      const order = await repo.findInScope(scope, id);
      if (!order) throw new OrderNotFoundException();
      const now = await repo.now();
      const tickets = await this.tickets.read(trx, order);
      return {
        ...checkoutBill(order, now),
        createdAt: order.createdAt,
        paidAt: order.paidAt,
        tickets,
        availableActions: ticketActions(tickets),
        cancellation: cancellationStatus(
          {
            ...order,
            paid: order.status === 'paid',
            concessionsCollected: order.concessionsCollectedAt !== null,
            ticketCheckedIn: tickets.tickets.some((ticket) => ticket.status === 'checked_in'),
          },
          now,
        ),
        refunds: await this.refunds.forOrder(trx, id),
      };
    }, READ_ONLY);
  }
}
