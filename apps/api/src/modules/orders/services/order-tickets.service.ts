import type { Knex } from 'knex';
import type { OrderTickets, Ticket } from '@repo/contracts';
import type { OrderDetail } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import type { OrderTickets as TicketStore } from './orders.ports';

export class OrderTicketsService {
  constructor(
    private readonly orders: OrdersRepository,
    private readonly tickets: TicketStore,
  ) {}

  async read(trx: Knex.Transaction, order: OrderDetail): Promise<OrderTickets> {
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
    const rows = await this.tickets.forOrder(trx, order.id);
    if (rows.length !== order.seats.length) return empty;
    const tickets: Ticket[] = [];
    for (const seat of order.seats) {
      const issued = rows.find((t) => t.seatId === seat.seatId);
      if (!issued) return empty;
      const { ticketId, ticketCode, issuedAt } = issued;
      tickets.push({
        ticketId,
        ticketCode,
        issuedAt: issuedAt.toISOString(),
        qrPayload: ticketCode,
        status: 'issued',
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
    if (!tickets.length) return;
    const { movieTitle, cinemaName, roomName, startAt } = screening;
    return {
      to: order.contactEmail,
      data: {
        bookingCode: order.bookingCode,
        screening: { movieTitle, cinemaName, roomName, startsAt: startAt },
        tickets: tickets.map((t) => ({
          seatLabel: t.seatLabel,
          ticketCode: t.ticketCode!,
          qrPayload: t.qrPayload!,
        })),
      },
    };
  }
}
