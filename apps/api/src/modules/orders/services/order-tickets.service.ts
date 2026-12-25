import type { Knex } from 'knex';
import type { OrderTickets, Ticket } from '@repo/contracts';
import type { OrderDetail } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import type { IssuedSeat, OrderTickets as TicketStore } from './orders.ports';

export class OrderTicketsService {
  constructor(
    private readonly orders: OrdersRepository,
    private readonly tickets: TicketStore,
  ) {}

  /** `loaded`: the tickets of the order, when the caller already has them. */
  async read(
    trx: Knex.Transaction,
    order: OrderDetail,
    loaded?: readonly IssuedSeat[],
  ): Promise<OrderTickets> {
    const { showtimeId, cinemaName, roomName, movieTitle, startAt } = order;
    const screening = {
      showtimeId,
      cinemaName,
      roomName,
      movieTitle,
      startAt: startAt.toISOString(),
    };
    const empty = { screening, ticketsIssuedAt: null, tickets: [] };
    if (order.status !== 'paid' || !order.paidAt || !order.seats.length) return empty;
    if (await this.orders.with(trx).hasReleasedSeats(order.id)) return empty;
    const rows = loaded ?? (await this.tickets.forOrder(trx, order.id));
    if (rows.length !== order.seats.length) return empty;
    const tickets: Ticket[] = [];
    for (const seat of order.seats) {
      const issued = rows.find((t) => t.seatId === seat.seatId);
      if (!issued) return empty;
      const { ticketId, issuedAt, checkedInAt } = issued;
      // A used code opens nothing, so it is not shown or sent again.
      const ticketCode = checkedInAt ? null : issued.ticketCode;
      tickets.push({
        ticketId,
        ticketCode,
        issuedAt: issuedAt.toISOString(),
        qrPayload: ticketCode,
        status: checkedInAt ? 'checked_in' : 'issued',
        seatLabel: seat.seatLabel,
        seatTypeCode: seat.seatTypeCode,
        maxOccupancy: seat.maxOccupancy,
      });
    }
    return {
      screening,
      ticketsIssuedAt: new Date(Math.max(...rows.map((t) => t.issuedAt.getTime()))).toISOString(),
      tickets,
    };
  }

  async forDelivery(trx: Knex.Transaction, orderId: string) {
    const order = await this.orders.paidSnapshot(trx, orderId);
    if (!order) return;
    const { tickets, screening } = await this.read(trx, order);
    const usable = tickets.flatMap(({ seatLabel, ticketCode }) =>
      ticketCode ? [{ seatLabel, ticketCode, qrPayload: ticketCode }] : [],
    );
    if (!usable.length) return;
    const { movieTitle, cinemaName, roomName, startAt } = screening;
    return {
      to: order.contactEmail,
      data: {
        bookingCode: order.bookingCode,
        screening: { movieTitle, cinemaName, roomName, startsAt: startAt },
        tickets: usable,
      },
    };
  }
}
