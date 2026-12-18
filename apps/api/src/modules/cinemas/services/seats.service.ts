import type { Db } from '@repo/backend/database';
import { inCinemaScope, type AuthContext } from '@/common/auth';
import { diffChanges, type AuditContext, type AuditLogsService } from '@/modules/audit-logs';
import type {
  ScreeningSeatInventory,
  SeatStatusChanges,
  SeatWithDetails,
} from '../model/layout.model';
import type { LayoutRepository } from '../model/layout.repository';
import type { SeatsRepository } from '../model/seats.repository';
import { SeatException } from '../seats.errors';
import type { OrderSeatClaims, PublicScreeningReader, SeatShowtimeUsage } from './seat-ports';
import { resolveSeatAvailability } from './seats.policy';

export class SeatsService {
  constructor(
    private readonly db: Db,
    private readonly seats: SeatsRepository,
    private readonly layouts: Pick<LayoutRepository, 'findLayoutById'>,
    private readonly screenings: PublicScreeningReader,
    private readonly showtimes: SeatShowtimeUsage,
    private readonly claims: OrderSeatClaims,
    private readonly audit: Pick<AuditLogsService, 'record'>,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  getScreeningInventory(showtimeId: string): Promise<ScreeningSeatInventory> {
    const now = this.clock();
    return this.db.transaction(
      async (trx) => {
        const screening = await this.screenings.findPublicById(trx, showtimeId, now);
        if (!screening) {
          throw new SeatException('SEAT.SHOWTIME_NOT_FOUND', 'Screening not found');
        }
        const layout = await this.layouts.findLayoutById(screening.layoutId, trx);
        if (!layout) {
          throw new SeatException('SEAT.SHOWTIME_NOT_FOUND', 'Screening not found');
        }

        const seatIds = layout.seats.map((seat) => seat.id);
        const claimMap = await this.claims.byShowtimeSeats(trx, showtimeId, seatIds, now);

        return {
          showtimeId: screening.id,
          layoutId: layout.id,
          version: layout.version,
          gridRows: layout.gridRows,
          gridCols: layout.gridCols,
          capacity: layout.capacity,
          seats: layout.seats.map((seat) => ({
            ...seat,
            availability: resolveSeatAvailability(seat.status, claimMap.get(seat.id)),
          })),
        };
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  }

  async updateStatus(
    id: string,
    input: SeatStatusChanges,
    auth: AuthContext,
    actor: AuditContext,
  ): Promise<SeatWithDetails> {
    const scoped = await this.seats.findWithScope(id);
    if (!scoped || !inCinemaScope(auth, scoped.cinemaId)) {
      throw new SeatException('SEAT.NOT_FOUND', 'Seat not found');
    }

    return this.db.transaction(async (trx) => {
      const parents = await this.seats.lockParents(trx, {
        cinemaId: scoped.cinemaId,
        roomId: scoped.roomId,
        layoutId: scoped.layoutId,
      });
      if (!parents) {
        throw new SeatException('SEAT.NOT_FOUND', 'Seat not found');
      }
      if (parents.cinemaStatus === 'closed' || parents.roomStatus === 'closed') {
        throw new SeatException('SEAT.CLOSED', 'Closed cinemas or rooms cannot be modified');
      }

      const now = this.clock();
      // Lock active screenings before the seat row to match #148 (showtime -> seat) lock order.
      const showtimeIds =
        input.status === 'inactive'
          ? await this.showtimes.lockActiveShowtimeIdsByLayout(trx, scoped.layoutId, now)
          : [];

      const before = await this.seats.lockById(trx, id);
      if (!before) {
        throw new SeatException('SEAT.NOT_FOUND', 'Seat not found');
      }

      if (input.status === 'inactive' && before.status !== 'inactive' && showtimeIds.length > 0) {
        const claimed = await this.claims.claimedSeatIdsInShowtimes(trx, showtimeIds, [id], now);
        if (claimed.has(id)) {
          throw new SeatException(
            'SEAT.IN_USE',
            'Seat has active holds or sold tickets on scheduled screenings',
            'status',
          );
        }
      }

      if (before.status === input.status) {
        return { ...before, width: scoped.width, maxOccupancy: scoped.maxOccupancy };
      }

      const after = await this.seats.updateStatus(trx, id, input.status);
      await this.audit.record(trx, {
        ...actor,
        cinemaId: scoped.cinemaId,
        action: 'seat.status_change',
        targetType: 'seat',
        targetId: id,
        changes: diffChanges(before, after, ['status']),
      });

      return { ...after, width: scoped.width, maxOccupancy: scoped.maxOccupancy };
    });
  }
}
