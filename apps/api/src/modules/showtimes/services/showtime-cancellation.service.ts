import { databaseNow, type DatabaseClock } from '@/db/clock';
import { scopeToCinema } from '@/common/auth';
import { diffChanges, type BatchAuditWriter, type Operator } from '@/modules/audit-logs';
import type { Db } from '@repo/backend/database';
import type { Showtime } from '../model/showtimes.model';
import type { ShowtimesRepository } from '../model/showtimes.repository';
import {
  ShowtimeException,
  ScreeningFailures,
  orderedRows,
  singleScreening,
} from '../showtimes.errors';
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
    private readonly audit: BatchAuditWriter,
    private readonly bookings: ShowtimeBookings,
    private readonly clock: DatabaseClock = databaseNow,
  ) {}

  async cancel(id: string, input: CancelInput, operator: Operator) {
    const show = await singleScreening(this.cancelMany([id], input, operator));
    return { show, now: await this.clock(this.db) };
  }

  cancelMany(ids: string[], input: CancelInput, { auth, actor }: Operator) {
    return this.db.transaction(async (trx) => {
      const repo = this.repo.with(trx);
      const failures = new ScreeningFailures(ids);
      const locked = await repo.byIds(ids, scopeToCinema(auth), true);
      failures.requireIds(locked);
      const now = await this.clock(trx);
      const claims = await this.bookings.claimsMany(trx, ids);
      const started = new ShowtimeException(
        'SHOWTIME.ALREADY_STARTED',
        'The screening has already started',
      );
      ids.forEach((id, index) => {
        const show = locked.get(id)!;
        const claim = claims.get(id);
        if (show.status !== 'published')
          failures.add(
            index,
            new ShowtimeException(
              'SHOWTIME.INVALID_STATUS',
              show.status === 'cancelled'
                ? 'The screening is already cancelled'
                : 'Only published screenings can be cancelled; delete a draft instead',
            ),
          );
        else if (now >= show.startAt) failures.add(index, started);
        else if (claim && (claim.activeHolds > 0 || claim.activeOrders > 0))
          failures.add(
            index,
            new ShowtimeException(
              'SHOWTIME.HAS_BOOKINGS',
              'Seats are held or sold for this screening',
            ),
          );
      });
      failures.check();
      const shows = orderedRows(
        ids,
        await repo.cancelMany(ids, input.reason, input.note),
        failures,
        started,
      );
      await this.audit.recordMany(
        trx,
        shows.map((show) => ({
          ...actor,
          action: 'showtime.cancel',
          cinemaId: show.cinemaId,
          targetType: 'showtime',
          targetId: show.id,
          changes: diffChanges<Partial<Showtime>>(locked.get(show.id)!, show, AUDIT_FIELDS),
        })),
      );
      return shows;
    });
  }
}
