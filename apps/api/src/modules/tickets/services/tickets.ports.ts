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
  movieTitle: string;
  cinemaName: string;
  roomName: string;
  seats: HolderSeat[];
};

/** A seat still held by a paid order, with who booked it. */
export type TicketGuest = {
  orderId: string;
  seatId: string;
  seatLabel: string;
  seatTypeCode: string;
  customerName: string;
  bookingCode: string;
};

export interface TicketHolders {
  /** Holds the order still until the transaction ends; several tickets of it can lock it together. */
  lock(trx: Knex.Transaction, orderId: string): Promise<void>;
  /** Every seat of the screening whose ticket is still good. */
  guests(trx: Knex.Transaction, showtimeId: string): Promise<TicketGuest[]>;
  describe(trx: Knex.Transaction, orderIds: readonly string[]): Promise<Map<string, TicketHolder>>;
}

export type TicketScreening = { cinemaId: string; startAt: Date; endAt: Date };

/** Where and when a screening runs. Implemented by Showtimes. */
export interface TicketScreenings {
  findById(trx: Knex.Transaction, id: string): Promise<TicketScreening | undefined>;
}

/** Full names of the staff who scanned tickets. Implemented by Users. */
export interface TicketStaff {
  names(trx: Knex.Transaction, userIds: readonly string[]): Promise<Map<string, string>>;
}
