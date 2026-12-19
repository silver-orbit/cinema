import type { OrderStatus } from '@repo/contracts';
import type { Knex } from 'knex';
import type { OrderSeatClaims, SeatClaimStatus } from '@/modules/cinemas';

const ACTIVE_HOLD_STATUSES: readonly OrderStatus[] = ['pending', 'pending_payment'];

export class OrderSeatClaimsReader implements OrderSeatClaims {
  async byShowtimeSeats(
    trx: Knex.Transaction,
    showtimeId: string,
    seatIds: readonly string[],
    now: Date,
  ): Promise<Map<string, SeatClaimStatus>> {
    const result = new Map<string, SeatClaimStatus>();
    if (!seatIds.length) return result;

    const rows = await this.activeClaimsQuery(trx, seatIds, now)
      .where('os.showtime_id', showtimeId)
      .where('o.showtime_id', showtimeId)
      .select<{ seatId: string; status: OrderStatus }[]>('os.seat_id as seatId', 'o.status');

    for (const row of rows) {
      const next: SeatClaimStatus = row.status === 'paid' ? 'sold' : 'held';
      // Sold takes precedence if concurrent/historical rows ever overlap.
      if (result.get(row.seatId) !== 'sold') result.set(row.seatId, next);
    }
    return result;
  }

  async claimedSeatIdsInShowtimes(
    trx: Knex.Transaction,
    showtimeIds: readonly string[],
    seatIds: readonly string[],
    now: Date,
  ): Promise<Set<string>> {
    if (!showtimeIds.length || !seatIds.length) return new Set();

    const rows = await this.activeClaimsQuery(trx, seatIds, now)
      .whereIn('os.showtime_id', showtimeIds)
      .whereIn('o.showtime_id', showtimeIds)
      .distinct<{ seatId: string }[]>('os.seat_id as seatId');

    return new Set(rows.map((row) => row.seatId));
  }

  /**
   * Unreleased paid rows stay claimed regardless of `expires_at`; pending/pending_payment
   * rows stay claimed strictly while `expires_at > now` (ignoring `payment_expires_at`).
   */
  private activeClaimsQuery(trx: Knex.Transaction, seatIds: readonly string[], now: Date) {
    return trx('order_seats as os')
      .join('orders as o', 'o.id', 'os.order_id')
      .whereIn('os.seat_id', seatIds)
      .whereNull('os.released_at')
      .where((q) =>
        q
          .where('o.status', 'paid')
          .orWhere((open) =>
            open.whereIn('o.status', ACTIVE_HOLD_STATUSES).where('o.expires_at', '>', now),
          ),
      );
  }
}
