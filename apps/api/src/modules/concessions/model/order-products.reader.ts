import type { Knex } from 'knex';
import type { OrderProducts } from '@/modules/orders';

export class OrderProductsReader implements OrderProducts {
  async lockAvailable(trx: Knex.Transaction, cinemaId: string, ids: readonly string[]) {
    if (!ids.length) return [];
    // Offering writes already lock the parent cinema for update.
    return trx('concessions as c')
      .join('cinema_concessions as cc', 'cc.concession_id', 'c.id')
      .where({ 'cc.cinema_id': cinemaId, 'cc.active': true, 'c.status': 'active' })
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
