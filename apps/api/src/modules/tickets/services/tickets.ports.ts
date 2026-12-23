import type { OrderStatus } from '@repo/contracts';
import type { Knex } from 'knex';

/** A seat line of an order, as saved when it was bought. */
export type HolderSeat = {
  seatId: string;
  seatLabel: string;
  seatTypeCode: string;
  maxOccupancy: number;
  released: boolean;
};

/** What Tickets needs to know about the order behind a ticket. Implemented by Orders. */
export type TicketHolder = {
  orderId: string;
  status: OrderStatus;
  paidAt: Date | null;
  showtimeId: string;
  seats: HolderSeat[];
};

export interface TicketHolders {
  describe(trx: Knex.Transaction, orderIds: readonly string[]): Promise<Map<string, TicketHolder>>;
}

/** The cinema of a screening. Implemented by Showtimes. */
export interface TicketScreenings {
  findById(trx: Knex.Transaction, id: string): Promise<{ cinemaId: string } | undefined>;
}
