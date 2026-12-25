import type { TimingPolicy } from './order-deadlines';
import type { SortValue } from '@/common/requests';
import type { OrderStatus } from '@repo/contracts';

/** Resolved by the server. Never accept these fields from the checkout body. */
export type OrderOwner =
  { userId: string; guestSessionHash: null } | { userId: null; guestSessionHash: string };

export type OrderSeat = {
  seatId: string;
  layoutId: string;
  seatLabel: string;
  seatTypeCode: string;
  maxOccupancy: number;
  unitAmount: number;
};
export type OrderConcession = {
  concessionId: string;
  concessionName: string;
  quantity: number;
  unitAmount: number;
};
export type OrderLines = { seats: OrderSeat[]; concessions: OrderConcession[] };
export type PricedBill = OrderLines & { totalAmount: number };
export type OrderSnapshot = {
  contactName: string;
  contactEmail: string;
  cinemaName: string;
  roomName: string;
  movieTitle: string;
  startAt: Date;
};
/** Refunds `percent` of the order while at least `hours` remain before the screening. */
export type CancellationTier = { hours: number; percent: number };
export type NewOrder = OrderOwner &
  OrderSnapshot &
  PricedBill & {
    showtimeId: string;
    cinemaId: string;
    cancellationTiers: readonly CancellationTier[];
    bookingCode: string;
    idempotencyKey: string;
    requestHash: string;
    salesCloseAt: Date;
  };
export type Order = Omit<
  NewOrder,
  'salesCloseAt' | 'seats' | 'concessions' | 'userId' | 'guestSessionHash'
> &
  OrderOwner & {
    id: string;
    status: OrderStatus;
    timingPolicy: TimingPolicy;
    version: number;
    createdAt: Date;
    updatedAt: Date;
    expiresAt: Date;
    confirmedAt: Date | null;
    paymentExpiresAt: Date | null;
    paidAt: Date | null;
    cancelledAt: Date | null;
    concessionsCollectedAt: Date | null;
    concessionsCollectedBy: string | null;
  };
export type OrderDetail = Order & OrderLines;

export type ConfirmOrderPaymentWindow = {
  confirmedAt: Date;
  paymentExpiresAt: Date;
  expiresAt: Date;
};

/** The cinema whose orders staff may use. `cinemaId: null` is a chain-wide admin. */
export type CinemaScope = { cinemaId: string | null };

export const ORDER_SORT_FIELDS = ['createdAt', 'totalAmount'] as const;
export type OrderSortField = (typeof ORDER_SORT_FIELDS)[number];
/** `from` and `to` are booking dates in Vietnam, both inclusive. */
export type OrderListFilter = {
  from: string;
  to: string;
  cinemaId?: string;
  status?: OrderStatus;
  q?: string;
  sort: SortValue<OrderSortField>[];
};
export type LineCounts = { seatCount: number; concessionCount: number };

/** Whose orders a history read may return: a signed-in customer, or a guest email verified by OTP. */
export type HistoryScope = { userId: string } | { guestEmail: string; bookingCode: string | null };
