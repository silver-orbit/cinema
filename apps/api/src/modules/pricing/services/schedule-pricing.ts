import type { Knex } from 'knex';
import type { SchedulePricing, ScheduleSeatType, ScreeningPriceInput } from '@/modules/showtimes';
import { lockPriceCoverage, sharePriceCoverage } from '../model/price-coverage.lock';
import { PriceListsRepository } from '../model/price-lists.repository';
import { MissingPriceException } from '../pricing.errors';
import { calculateSeatPrice } from './pricing.policy';

export class SchedulePricingReader implements SchedulePricing {
  async quoteForOrder(
    trx: Knex.Transaction,
    screening: ScreeningPriceInput,
    seats: readonly ScheduleSeatType[],
  ) {
    await sharePriceCoverage(trx);
    return this.quote(trx, screening, seats);
  }
  async quote(
    trx: Knex.Transaction,
    screening: ScreeningPriceInput,
    seats: readonly ScheduleSeatType[],
  ) {
    const lists = await new PriceListsRepository(trx).findEffective(
      screening.cinemaId,
      screening.showDate,
    );
    return seats.map((seat) => {
      const price = calculateSeatPrice(screening, seat, lists);
      if (!price) throw new MissingPriceException(seat.code);
      const { total, ...breakdown } = price;
      return { seatTypeCode: seat.code, maxOccupancy: seat.maxOccupancy, amount: total, breakdown };
    });
  }

  /**
   * Publish calls this after locking the screening. The lock keeps a price list write from removing
   * the price between this check and the commit, and makes such a write see the new screening.
   */
  async covers(
    trx: Knex.Transaction,
    screening: ScreeningPriceInput,
    seats: readonly ScheduleSeatType[],
  ) {
    await lockPriceCoverage(trx);
    const lists = await new PriceListsRepository(trx).findEffective(
      screening.cinemaId,
      screening.showDate,
    );
    return seats.every((seat) => calculateSeatPrice(screening, seat, lists) !== null);
  }
}
