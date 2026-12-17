import type { Db } from '@repo/backend/database';
import { scopeToCinema } from '@/common/auth';
import { diffChanges, type AuditLogsService } from '@/modules/audit-logs';
import type { Showtime } from '../model/showtimes.model';
import type { ShowtimesRepository } from '../model/showtimes.repository';
import { ShowtimeException } from '../showtimes.errors';
import type { ShowtimeBookings } from './booking-ports';
import type { Operator } from './showtimes.service';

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
    private readonly audit: Pick<AuditLogsService, 'record'>,
    /** Until booking is wired (#148, #149) there are no holds or orders to protect. */
    private readonly bookings?: ShowtimeBookings,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  cancel(id: string, input: CancelInput, { auth, actor }: Operator): Promise<Showtime> {
    return this.db.transaction(async (trx) => {
      const show = await this.repo.lockById(trx, id, scopeToCinema(auth));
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
      const now = this.clock();
      if (now >= show.startAt)
        throw new ShowtimeException(
          'SHOWTIME.ALREADY_STARTED',
          'The screening has already started',
        );
      const claims = await this.bookings?.claims(trx, id);
      if (claims && (claims.activeHolds > 0 || claims.activeOrders > 0))
        throw new ShowtimeException(
          'SHOWTIME.HAS_BOOKINGS',
          'Seats are held or sold for this screening',
        );

      const cancelled = await this.repo.cancel(trx, id, input.reason, input.note, now);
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
  }
}
