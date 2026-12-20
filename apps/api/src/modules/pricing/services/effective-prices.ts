import type { Knex } from 'knex';
import type { PriceListDetail } from '../model/price-lists.model';
import type { PriceListsRepository } from '../model/price-lists.repository';

/** Discard the lookup when this transaction ends. */
export function effectivePricesFor(lists: PriceListsRepository<Knex.Transaction>) {
  const cache = new Map<string, PriceListDetail[]>();
  return async ({ cinemaId, showDate }: { cinemaId: string; showDate: string }) => {
    const key = cinemaId + '|' + showDate;
    let rows = cache.get(key);
    if (!rows) {
      rows = await lists.findEffective(cinemaId, showDate);
      cache.set(key, rows);
    }
    return rows;
  };
}
