import type { Knex } from 'knex';
import type { SchedulePricing, ScheduleSeatType, ScreeningPriceInput } from '@/modules/showtimes';
import { PriceListsRepository } from '../model/price-lists.repository';
import { calculateSeatPrice } from './pricing.policy';

export class SchedulePricingReader implements SchedulePricing {
  async covers(
    trx: Knex.Transaction,
    screening: ScreeningPriceInput,
    seats: readonly ScheduleSeatType[],
  ) {
    const lists = await new PriceListsRepository(trx).findEffective(
      screening.cinemaId,
      screening.showDate,
    );
    return seats.every((seat) => calculateSeatPrice(screening, seat, lists) !== null);
  }
}
