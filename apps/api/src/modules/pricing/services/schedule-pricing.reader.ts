import type { OnSaleScreeningDate, SeatPricingCoverage } from '@/modules/cinemas';
import type { SchedulePricing, ScheduleSeatType, ScreeningPriceInput } from '@/modules/showtimes';
import type { Knex } from 'knex';
import { lockPriceCoverage, sharePriceCoverage } from '../model/price-coverage.lock';
import type { PriceListsRepository } from '../model/price-lists.repository';
import { effectivePricesFor } from './effective-prices';

import { MissingPriceException } from '../pricing.errors';
import { calculateSeatPrice, hasSeatTypeBasePrice } from './pricing.policy';

export class SchedulePricingReader implements SchedulePricing, SeatPricingCoverage {
  constructor(private readonly lists: PriceListsRepository) {}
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
    const lists = await this.lists.with(trx).findEffective(screening.cinemaId, screening.showDate);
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
    seats: readonly ScheduleSeatType[] | (() => Promise<readonly ScheduleSeatType[]>),
  ) {
    await lockPriceCoverage(trx);
    const resolvedSeats = typeof seats === 'function' ? await seats() : seats;
    const lists = await this.lists.with(trx).findEffective(screening.cinemaId, screening.showDate);
    return resolvedSeats.every((seat) => calculateSeatPrice(screening, seat, lists) !== null);
  }

  async ensureSeatTypePriced(
    trx: Knex.Transaction,
    seatTypeCode: string,
    readScreenings: () => Promise<readonly OnSaleScreeningDate[]>,
  ): Promise<boolean> {
    await lockPriceCoverage(trx);
    const screenings = await readScreenings();
    if (!screenings.length) return true;

    const effective = effectivePricesFor(this.lists.with(trx));
    for (const screening of screenings) {
      const lists = await effective(screening);
      if (!hasSeatTypeBasePrice(screening, seatTypeCode, lists)) return false;
    }
    return true;
  }
}
