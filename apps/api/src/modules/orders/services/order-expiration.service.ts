import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { OrdersRepository } from '../model/orders.repository';

export interface ExpirationScreenings {
  tryLock(trx: Knex.Transaction, id: string): Promise<boolean>;
}

export class OrderExpirationService {
  constructor(
    private readonly db: Db,
    private readonly orders: Pick<OrdersRepository, 'dueScreenings' | 'expireForShowtime'>,
    private readonly screenings: ExpirationScreenings,
  ) {}

  // Each transaction rechecks eligibility after locking, even for a delayed or duplicate job.
  async expireScreening(id: string) {
    return this.db.transaction(async (trx) => {
      if (!(await this.screenings.tryLock(trx, id))) return null;
      return this.orders.expireForShowtime(trx, id);
    });
  }

  async runBatch(limit: number, onFailure?: (showtimeId: string, err: unknown) => void) {
    const ids = await this.orders.dueScreenings(limit);
    const result = { candidates: ids.length, expired: 0, skipped: 0, failed: 0 };
    for (const id of ids) {
      try {
        const count = await this.expireScreening(id);
        if (count === null) result.skipped++;
        else result.expired += count;
      } catch (err) {
        onFailure?.(id, err);
        result.failed++;
      }
    }
    return result;
  }
}
