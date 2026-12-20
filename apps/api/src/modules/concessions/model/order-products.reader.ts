import type { OrderProducts } from '@/modules/orders';
import type { Knex } from 'knex';
import { availableConcessions } from './concessions.repository';

export class OrderProductsReader implements OrderProducts {
  async lockAvailable(trx: Knex.Transaction, cinemaId: string, ids: readonly string[]) {
    if (!ids.length) return [];
    // Offering writes already lock the parent cinema for update.
    return availableConcessions(trx, cinemaId)
      .whereIn('c.id', ids)
      .orderBy('c.id')
      .forShare('c', 'cc')
      .select<{ id: string; name: string; price: number }[]>(
        'c.id',
        'c.name',
        trx.raw('coalesce(cc.price_override,c.price) as price'),
      );
  }
}
