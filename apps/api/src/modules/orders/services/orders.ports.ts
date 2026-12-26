import type { Showtime } from '@/modules/showtimes';
import type { LatePaymentReason, PaymentAttempt, PaymentCancelOutcome } from '@repo/backend';
import type { Dimension, Experience, PaymentQr, RefundView, SeatPosition } from '@repo/contracts';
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
  /** Cancels any active payment link; returns `unknown` on timeout or gateway error. */
  cancel(orderId: string, requestId?: string): Promise<PaymentCancelOutcome>;
}

/** Payment attempts for an order, newest first. Implemented by PaymentClient. */
export interface OrderPaymentHistory {
  listAttempts(orderId: string, requestId?: string): Promise<PaymentAttempt[]>;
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
  activeSeats(trx: Knex.Transaction, layoutId: string): Promise<SeatPosition[]>;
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

export type IssuedSeat = {
  seatId: string;
  ticketId: string;
  ticketCode: string;
  issuedAt: Date;
  checkedInAt: Date | null;
  checkedInBy: string | null;
};
export interface OrderTickets {
  issueForOrder(
    trx: Knex.Transaction,
    orderId: string,
    seatIds: readonly string[],
  ): Promise<IssuedSeat[]>;
  forOrder(trx: Knex.Transaction, orderId: string): Promise<IssuedSeat[]>;
}

/** Full names of the staff who worked on an order. Implemented by Users. */
export interface OrderStaff {
  names(trx: Knex.Transaction, userIds: readonly string[]): Promise<Map<string, string>>;
}

export type TicketEmailRequestKind = 'initial' | 'resend';
export type TicketEmailRequest = { id: string; orderId: string; kind: TicketEmailRequestKind };

/** Durable ticket emails. Implemented by Delivery, which sends them after commit. */
export interface OrderTicketDelivery {
  enqueueInitial(trx: Knex.Transaction, orderId: string): Promise<void>;
  /** The request saved under this idempotency key, for any order. */
  findRequest(trx: Knex.Transaction, key: string): Promise<TicketEmailRequest | undefined>;
  /** Resend requests of the order created in the last `windowSeconds`, and when the oldest was. */
  recentResends(
    trx: Knex.Transaction,
    orderId: string,
    windowSeconds: number,
  ): Promise<{ count: number; oldestAt: Date | null }>;
  /** Saves a resend request; undefined when another request took the key first. */
  enqueueResend(trx: Knex.Transaction, orderId: string, key: string): Promise<string | undefined>;
}

/** A full payment that its order cannot use. `paymentEventId` is already saved. */
export type LatePaymentReceipt = {
  orderId: string;
  cinemaId: string;
  paymentEventId: string;
  amount: number;
  reason: LatePaymentReason;
};
/** Returns such a payment in full. Implemented by Refunds. */
export interface LatePaymentRefunds {
  createForReceipt(trx: Knex.Transaction, receipt: LatePaymentReceipt): Promise<void>;
}

/** A refund as the owner of its order may see it. */
export type OrderRefund = Omit<RefundView, 'createdAt' | 'completedAt'> & {
  createdAt: Date;
  completedAt: Date | null;
};
/** A refund as managers see it on the order; `processedBy` is a staff account. */
export type ProcessedRefund = Pick<
  OrderRefund,
  'refundId' | 'source' | 'status' | 'amount' | 'createdAt' | 'completedAt'
> & { processedBy: string | null };
/** Refunds of an order, newest first. Implemented by Refunds. */
export interface OrderRefunds {
  forOrder(trx: Knex.Transaction, orderId: string): Promise<OrderRefund[]>;
  processedForOrder(trx: Knex.Transaction, orderId: string): Promise<ProcessedRefund[]>;
}

/**
 * One-time code for a guest booking lookup, keyed by a hash of the normalized email.
 * Auth's OTP store implements it under its own purpose, apart from account codes.
 */
export interface BookingLookupOtp {
  readonly ttlMinutes: number;
  /** Returns the raw code; throws 429 while the previous code is cooling down. */
  issue(subject: string, bookingCode?: string): Promise<string>;
  /** Same cooldown and 429 as `issue`, but keeps the current code valid. */
  holdCooldown(subject: string): Promise<void>;
  /**
   * Consumes the code once and returns the booking code filter it was issued with. A wrong,
   * expired or discarded code all throw the same 422, whether or not a code was ever issued.
   */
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
