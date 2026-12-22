import type { Knex } from 'knex';
import type { ShowtimeBookings } from '@/modules/showtimes';

export class OrderClaimsReader implements ShowtimeBookings {
  async claims(trx: Knex.Transaction, showtimeId: string) {
    return (
      (await this.claimsMany(trx, [showtimeId])).get(showtimeId) ?? {
        activeHolds: 0,
        activeOrders: 0,
      }
    );
  }
  async claimsMany(trx: Knex.Transaction, ids: string[]) {
    const counts = await trx('orders')
      .whereIn('showtime_id', ids)
      .groupBy('showtime_id')
      .where((q) =>
        q
          .where('status', 'paid')
          .orWhere((open) =>
            open
              .whereIn('status', ['pending', 'pending_payment'])
              .where('expires_at', '>', trx.raw('(SELECT clock_timestamp())')),
          ),
      )
      .select<{ id: string; activeHolds: number; activeOrders: number }[]>(
        'showtime_id as id',
        trx.raw(`count(*) FILTER (WHERE status = 'pending')::int AS "activeHolds"`),
        trx.raw(`count(*) FILTER (WHERE status <> 'pending')::int AS "activeOrders"`),
      );
    return new Map(counts.map(({ id, ...claims }) => [id, claims]));
  }
}
