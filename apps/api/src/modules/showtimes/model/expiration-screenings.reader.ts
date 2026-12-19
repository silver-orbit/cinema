import type { Knex } from 'knex';
import type { ExpirationScreenings } from '@/modules/orders';

export class ExpirationScreeningsReader implements ExpirationScreenings {
  async tryLock(trx: Knex.Transaction, id: string) {
    const row = await trx('showtimes')
      .where({ id })
      .forUpdate()
      .skipLocked()
      .first<{ id: string }>('id');
    return Boolean(row);
  }
}
