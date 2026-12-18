import type { Knex } from 'knex';
import type { ShowtimeBookings } from '@/modules/showtimes';

export class OrderClaimsReader implements ShowtimeBookings {
  async claims(trx: Knex.Transaction, showtimeId: string) {
    const counts = await trx('orders')
      .where({ showtime_id: showtimeId })
      .where((q) =>
        q
          .where('status', 'paid')
          .orWhere((open) =>
            open
              .whereIn('status', ['pending', 'pending_payment'])
              .where('expires_at', '>', trx.raw('clock_timestamp()')),
          ),
      )
      .select<{ activeHolds: number; activeOrders: number }[]>(
        trx.raw(`count(*) FILTER (WHERE status = 'pending')::int AS "activeHolds"`),
        trx.raw(`count(*) FILTER (WHERE status <> 'pending')::int AS "activeOrders"`),
      );
    return counts[0]!;
  }
}
