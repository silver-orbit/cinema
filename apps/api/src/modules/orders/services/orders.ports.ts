import type { Showtime } from '@/modules/showtimes';
import type { Dimension, Experience, PaymentQr } from '@repo/contracts';
import type { Knex } from 'knex';
import type { OrderSeat } from '../model/orders.model';

export type OrderPaymentRequest = {
  orderId: string;
  amount: number;
  expiresAt: Date;
  providerExpiresAt?: Date;
  requestId?: string;
};

export type OrderPaymentLink =
  | {
      status: 'pending';
      paymentId: string;
      checkoutUrl: string;
      checkoutExpiresAt?: Date;
      qr: PaymentQr | null;
    }
  | { status: 'expired' | 'amount_mismatch' | 'unavailable' };

export interface OrderPayments {
  createLink(input: OrderPaymentRequest): Promise<OrderPaymentLink>;
}

export type SelectedSeat = Omit<OrderSeat, 'unitAmount'>;
export type VenueKeys = Pick<Showtime, 'cinemaId' | 'roomId' | 'layoutId'>;
export interface OrderVenues {
  lockVenue(
    trx: Knex.Transaction,
    keys: VenueKeys,
  ): Promise<{ cinemaName: string; roomName: string } | undefined>;
  lockSeats(
    trx: Knex.Transaction,
    layoutId: string,
    ids: readonly string[],
  ): Promise<SelectedSeat[]>;
}

export interface OrderProducts {
  lockAvailable(
    trx: Knex.Transaction,
    cinemaId: string,
    ids: readonly string[],
  ): Promise<{ id: string; name: string; price: number }[]>;
}

export interface OrderScreenings {
  findById(trx: Knex.Transaction, id: string): Promise<Showtime | undefined>;
  lockById(trx: Knex.Transaction, id: string): Promise<Showtime | undefined>;
}

type Format = { dimension: Dimension; experience: Experience };
export interface OrderVersions {
  lockVersions(
    trx: Knex.Transaction,
    ids: readonly string[],
  ): Promise<Map<string, Format & { active: boolean; published: boolean }>>;
}

export interface OrderFilms {
  films(
    trx: Knex.Transaction,
    ids: readonly string[],
  ): Promise<Map<string, { movie: { title: string } }>>;
}

export interface OrderPricing {
  quote(
    trx: Knex.Transaction,
    screening: Format & { cinemaId: string; showDate: string },
    seats: readonly { code: string; maxOccupancy: number }[],
  ): Promise<{ seatTypeCode: string; amount: number }[]>;
}

export type OrderCatalog = {
  screenings: OrderScreenings;
  venues: OrderVenues;
  versions: OrderVersions;
  films: OrderFilms;
  products: OrderProducts;
  pricing: OrderPricing;
};

export type IssuedSeat = { seatId: string; ticketId: string; ticketCode: string; issuedAt: Date };
export interface OrderTickets {
  issueForOrder(
    trx: Knex.Transaction,
    orderId: string,
    seatIds: readonly string[],
  ): Promise<IssuedSeat[]>;
  forOrder(trx: Knex.Transaction, orderId: string): Promise<IssuedSeat[]>;
  /** One query for a page of orders; orders without tickets are missing from the map. */
  forOrders(trx: Knex.Transaction, orderIds: readonly string[]): Promise<Map<string, IssuedSeat[]>>;
}
export interface OrderTicketDelivery {
  enqueueInitial(trx: Knex.Transaction, orderId: string): Promise<void>;
}
