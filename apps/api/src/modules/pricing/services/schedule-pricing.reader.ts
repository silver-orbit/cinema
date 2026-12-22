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
  async coversMany(
    trx: Knex.Transaction,
    screenings: (ScreeningPriceInput & { id: string; layoutId: string })[],
    readSeats: () => Promise<Map<string, ScheduleSeatType[]>>,
  ) {
    await lockPriceCoverage(trx);
    const seats = await readSeats();
    const keyOf = ({ cinemaId, showDate }: Pick<ScreeningPriceInput, 'cinemaId' | 'showDate'>) =>
      cinemaId + ':' + showDate;
    const keys = new Map(
      screenings.map(({ cinemaId, showDate }) => [
        keyOf({ cinemaId, showDate }),
        { cinemaId, showDate },
      ]),
    );
    const lists = await this.lists
      .with(trx)
      .findEffectiveMany(Array.from(keys, ([scopeKey, key]) => ({ ...key, scopeKey })));
    const covered = new Set<string>();
    for (const show of screenings) {
      const effective = lists.get(keyOf(show)) ?? [];
      const types = seats.get(show.layoutId);
      if (
        types?.length &&
        types.every((seat) => calculateSeatPrice(show, seat, effective) !== null)
      )
        covered.add(show.id);
    }
    return covered;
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
