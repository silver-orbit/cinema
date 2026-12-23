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
}
export interface OrderTicketDelivery {
  enqueueInitial(trx: Knex.Transaction, orderId: string): Promise<void>;
}

/**
 * One-time code for a guest booking lookup, keyed by a hash of the normalized email.
 * Auth's OTP store implements it under its own purpose, apart from account codes.
 */
export interface BookingLookupOtp {
  readonly ttlMinutes: number;
  /** Returns the raw code; throws 429 while the previous code is cooling down. */
  issue(subject: string, bookingCode?: string): Promise<string>;
  /** Consumes the code once and returns the booking code filter it was issued with. */
  verify(subject: string, code: string): Promise<string | undefined>;
}

export interface BookingLookupMailer {
  send(input: {
    template: 'booking-lookup-otp';
    to: string;
    data: { code: string; expiresInMinutes: number };
    idempotencyKey: string;
    requestId?: string;
  }): Promise<unknown>;
}

/** What a verified lookup may read: guest orders of this email, optionally one booking code. */
export type BookingLookupGrant = { email: string; bookingCode: string | null };

export interface BookingLookupSessions {
  readonly ttlSeconds: number;
  create(grant: BookingLookupGrant): Promise<{ token: string; expiresAt: Date }>;
  find(token: string): Promise<BookingLookupGrant | undefined>;
}
