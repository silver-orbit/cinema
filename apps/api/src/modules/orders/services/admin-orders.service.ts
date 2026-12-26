import { toOffset, type PageQuery } from '@/common/requests';
import type { Db } from '@repo/backend/database';
import type { OrderStatus, Page, TicketStatus } from '@repo/contracts';
import type {
  CinemaScope,
  LineCounts,
  Order,
  OrderDetail,
  OrderListFilter,
} from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import { OrderNotFoundException } from '../orders.errors';
import { adminTicketStatus, orderTimeline, type TimelineEvent } from './admin-orders.policy';
import { effectiveStatus } from './order.policy';
import type { PaymentAttempt } from '@repo/backend';
import type {
  ProcessedRefund,
  OrderPaymentHistory,
  OrderRefunds,
  OrderStaff,
  OrderTickets,
} from './orders.ports';

const READ_ONLY = { isolationLevel: 'repeatable read', readOnly: true } as const;

export type AdminOrderRow = Omit<Order, 'status'> & LineCounts & { status: OrderStatus };
export type AdminOrderTicket = {
  ticketId: string;
  ticketCode: string;
  seatLabel: string;
  status: TicketStatus;
  checkedInAt: Date | null;
  checkedInBy: string | null;
};
/** Staff appear by full name in `checkedInBy`, `concessionsCollectedBy` and `timeline.by`. */
export type AdminOrder = {
  order: AdminOrderRow & Pick<OrderDetail, 'seats' | 'concessions'>;
  tickets: AdminOrderTicket[];
  concessionsCollectedBy: string | null;
  refunds: ProcessedRefund[];
  timeline: TimelineEvent[];
};

/** Read-only view of orders: a manager sees their cinema, an admin sees all of them. */
export class AdminOrdersService {
  constructor(
    private readonly db: Db,
    private readonly orders: OrdersRepository,
    private readonly tickets: OrderTickets,
    private readonly refunds: OrderRefunds,
    private readonly staff: OrderStaff,
    private readonly paymentHistory: OrderPaymentHistory,
  ) {}

  list(
    scope: CinemaScope,
    { page, limit, ...filter }: PageQuery & OrderListFilter,
  ): Promise<Page<AdminOrderRow>> {
    return this.db.transaction(async (trx) => {
      const repo = this.orders.with(trx);
      const now = await repo.now();
      const { rows, total } = await repo.listAtCinema(
        scope,
        filter,
        now,
        toOffset({ page, limit }),
      );
      const counts = await repo.countLines(rows.map((order) => order.id));
      const items = rows.map((order) => ({
        ...order,
        ...counts.get(order.id)!,
        status: effectiveStatus(order, now),
      }));
      return { items, page, limit, total };
    }, READ_ONLY);
  }

  get(scope: CinemaScope, id: string): Promise<AdminOrder> {
    return this.db.transaction(async (trx) => {
      const repo = this.orders.with(trx);
      const order = await repo.findAtCinema(scope, { id });
      if (!order) throw new OrderNotFoundException();
      const now = await repo.now();
      const issued = new Map(
        (await this.tickets.forOrder(trx, id)).map((ticket) => [ticket.seatId, ticket]),
      );
      const released = await repo.hasReleasedSeats(id);
      const refunds = await this.refunds.processedForOrder(trx, id);
      const events = orderTimeline(order, [...issued.values()], refunds);
      const staffIds = new Set(events.flatMap(({ by }) => by ?? []));
      const names = await this.staff.names(trx, [...staffIds]);
      const nameOf = (userId: string | null) => (userId && names.get(userId)) || null;
      return {
        order: {
          ...order,
          status: effectiveStatus(order, now),
          seatCount: order.seats.length,
          concessionCount: order.concessions.length,
        },
        tickets: order.seats.flatMap(({ seatId, seatLabel }) => {
          const ticket = issued.get(seatId);
          if (!ticket) return [];
          const { ticketId, ticketCode, checkedInAt } = ticket;
          const status = adminTicketStatus(order, released, checkedInAt);
          const checkedInBy = nameOf(ticket.checkedInBy);
          return [{ ticketId, ticketCode, seatLabel, status, checkedInAt, checkedInBy }];
        }),
        concessionsCollectedBy: nameOf(order.concessionsCollectedBy),
        refunds,
        timeline: events.map((event) => ({ ...event, by: nameOf(event.by) })),
      };
    }, READ_ONLY);
  }

  async listPayments(
    scope: CinemaScope,
    id: string,
    requestId?: string,
  ): Promise<PaymentAttempt[]> {
    // Check order existence in a short read-only transaction before calling Payment.
    const order = await this.db.transaction(
      (trx) => this.orders.with(trx).findAtCinema(scope, { id }),
      READ_ONLY,
    );
    if (!order) throw new OrderNotFoundException();
    return this.paymentHistory.listAttempts(id, requestId);
  }
}
