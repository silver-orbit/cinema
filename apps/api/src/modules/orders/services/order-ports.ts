import type { CreatePaymentBody, CreatePaymentDto } from '@repo/backend';
import type { Knex } from 'knex';
import type {
  CatalogFilms,
  SchedulePricing,
  ScheduleVersions,
  Showtime,
} from '@/modules/showtimes';
import type { OrderSeat } from '../model/orders.model';

export type OrderPaymentRequest = CreatePaymentBody & { requestId?: string };
export interface OrderPayments {
  createLink(input: OrderPaymentRequest): Promise<CreatePaymentDto>;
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
  findById(id: string, trx: Knex.Transaction): Promise<Showtime | undefined>;
  lockById(trx: Knex.Transaction, id: string): Promise<Showtime | undefined>;
}
export type OrderCatalog = {
  screenings: OrderScreenings;
  venues: OrderVenues;
  versions: Pick<ScheduleVersions, 'lockVersions'>;
  films: Pick<CatalogFilms, 'films'>;
  products: OrderProducts;
  pricing: Pick<SchedulePricing, 'quote'>;
};
