import type { Knex } from 'knex';
import type { OnSaleScreeningDate, SeatPricingCoverage } from '@/modules/cinemas';
import type { SchedulePricing, ScheduleSeatType, ScreeningPriceInput } from '@/modules/showtimes';
import { lockPriceCoverage, sharePriceCoverage } from '../model/price-coverage.lock';
import { PriceListsRepository } from '../model/price-lists.repository';
import { MissingPriceException } from '../pricing.errors';
import { calculateSeatPrice, hasSeatTypeBasePrice } from './pricing.policy';

export class SchedulePricingReader implements SchedulePricing, SeatPricingCoverage {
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
    seats: readonly ScheduleSeatType[] | (() => Promise<readonly ScheduleSeatType[]>),
  ) {
    await lockPriceCoverage(trx);
    const resolvedSeats = typeof seats === 'function' ? await seats() : seats;
    const lists = await new PriceListsRepository(trx).findEffective(
      screening.cinemaId,
      screening.showDate,
    );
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

    const repo = new PriceListsRepository(trx);
    const seen = new Set<string>();
    for (const screening of screenings) {
      const key = `${screening.cinemaId}|${screening.showDate}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const lists = await repo.findEffective(screening.cinemaId, screening.showDate);
      if (!hasSeatTypeBasePrice(screening, seatTypeCode, lists)) return false;
    }
    return true;
  }
}
