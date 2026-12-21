import { databaseNow, type DatabaseClock } from '@/db/clock';
import { scopeToCinema } from '@/common/auth';
import { diffChanges, type AuditWriter, type Operator } from '@/modules/audit-logs';
import type { Db } from '@repo/backend/database';
import type { Showtime } from '../model/showtimes.model';
import type { ShowtimesRepository } from '../model/showtimes.repository';
import { ShowtimeException } from '../showtimes.errors';
import type { ShowtimeBookings } from './schedule.ports';

export type CancelInput = { reason: string; note: string | null };

const AUDIT_FIELDS = [
  'status',
  'cancelReason',
  'cancelNote',
  'cancelledAt',
] as const satisfies readonly (keyof Showtime)[];

/**
 * Cancels a published screening before it starts. The row, its layout and its history stay; the
 * room exclusion only covers screenings that are not cancelled, so the slot frees itself.
 */
export class ShowtimeCancellationService {
  constructor(
    private readonly db: Db,
    private readonly repo: ShowtimesRepository,
    private readonly audit: AuditWriter,
    private readonly bookings: ShowtimeBookings,
    private readonly clock: DatabaseClock = databaseNow,
  ) {}

  async cancel(id: string, input: CancelInput, { auth, actor }: Operator) {
    const result = await this.db.transaction(async (trx) => {
      const repo = this.repo.with(trx);
      const show = await repo.lockById(id, scopeToCinema(auth));
      if (!show) throw new ShowtimeException('SHOWTIME.NOT_FOUND', 'Screening not found');
      // Checked under the lock, so a second request sees the first cancellation.
      if (show.status === 'cancelled')
        throw new ShowtimeException(
          'SHOWTIME.INVALID_STATUS',
          'The screening is already cancelled',
        );
      if (show.status !== 'published')
        throw new ShowtimeException(
          'SHOWTIME.INVALID_STATUS',
          'Only published screenings can be cancelled; delete a draft instead',
        );
      const now = await this.clock(trx);
      if (now >= show.startAt)
        throw new ShowtimeException(
          'SHOWTIME.ALREADY_STARTED',
          'The screening has already started',
        );
      const claims = await this.bookings.claims(trx, id);
      if (claims.activeHolds > 0 || claims.activeOrders > 0)
        throw new ShowtimeException(
          'SHOWTIME.HAS_BOOKINGS',
          'Seats are held or sold for this screening',
        );

      const cancelled = await repo.cancel(id, input.reason, input.note);
      if (!cancelled)
        throw new ShowtimeException(
          'SHOWTIME.ALREADY_STARTED',
          'The screening has already started',
        );
      await this.audit.record(trx, {
        ...actor,
        action: 'showtime.cancel',
        cinemaId: cancelled.cinemaId,
        targetType: 'showtime',
        targetId: id,
        changes: diffChanges<Partial<Showtime>>(show, cancelled, AUDIT_FIELDS),
      });
      return cancelled;
    });
    return { show: result, now: await this.clock(this.db) };
  }
}
