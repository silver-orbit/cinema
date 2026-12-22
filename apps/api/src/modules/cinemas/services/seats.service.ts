import { databaseNow, type DatabaseClock } from '@/db/clock';
import { inCinemaScope } from '@/common/auth';
import { diffChanges, type AuditWriter, type Operator } from '@/modules/audit-logs';
import type { Db } from '@repo/backend/database';
import { SeatException } from '../cinemas.errors';
import type {
  ScreeningSeatInventory,
  SeatStatusChanges,
  SeatWithDetails,
} from '../model/layout.model';
import type { LayoutRepository } from '../model/layout.repository';
import type { SeatsRepository } from '../model/seats.repository';
import type {
  OrderSeatClaims,
  PublicScreeningReader,
  SeatPricingCoverage,
  SeatShowtimeUsage,
} from './cinemas.ports';
import { resolveSeatAvailability } from './seats.policy';

export class SeatsService {
  constructor(
    private readonly db: Db,
    private readonly seats: SeatsRepository,
    private readonly layouts: LayoutRepository,
    private readonly screenings: PublicScreeningReader,
    private readonly showtimes: SeatShowtimeUsage,
    private readonly claims: OrderSeatClaims,
    private readonly pricing: SeatPricingCoverage,
    private readonly audit: AuditWriter,
    private readonly clock: DatabaseClock = databaseNow,
  ) {}

  getScreeningInventory(showtimeId: string): Promise<ScreeningSeatInventory> {
    return this.db.transaction(
      async (trx) => {
        const now = await this.clock(trx);
        const screening = await this.screenings.findPublicById(trx, showtimeId, now);
        if (!screening) {
          throw new SeatException('SEAT.SHOWTIME_NOT_FOUND', 'Screening not found');
        }
        const layout = await this.layouts.with(trx).findLayoutById(screening.layoutId);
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
          // Physical screening capacity includes inactive seats (#123), unlike layout summaries.
          capacity: layout.seats.reduce((total, seat) => total + seat.maxOccupancy, 0),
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
    { auth, actor }: Operator,
  ): Promise<SeatWithDetails> {
    const scoped = await this.seats.findWithScope(id);
    if (!scoped || !inCinemaScope(auth, scoped.cinemaId)) {
      throw new SeatException('SEAT.NOT_FOUND', 'Seat not found');
    }

    return this.db.transaction(async (trx) => {
      const seats = this.seats.with(trx);
      const parents = await seats.lockParents({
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

      // Lock active screenings before the seat row to match #148 (showtime -> seat) lock order.
      const showtimeIds =
        input.status === 'inactive'
          ? await this.showtimes.lockActiveShowtimeIdsByLayout(
              trx,
              scoped.layoutId,
              await this.clock(trx),
            )
          : [];

      const before = await seats.lockById(id);
      if (!before) {
        throw new SeatException('SEAT.NOT_FOUND', 'Seat not found');
      }

      if (before.status === input.status) {
        return { ...before, width: scoped.width, maxOccupancy: scoped.maxOccupancy };
      }

      if (input.status === 'inactive' && showtimeIds.length > 0) {
        // Re-read clock after acquiring locks so holds that expired while waiting do not block.
        const claimed = await this.claims.claimedSeatIdsInShowtimes(
          trx,
          showtimeIds,
          [id],
          await this.clock(trx),
        );
        if (claimed.has(id)) {
          throw new SeatException(
            'SEAT.IN_USE',
            'Seat has active holds or sold tickets on scheduled screenings',
            'status',
          );
        }
      }

      if (input.status === 'active') {
        const priced = await this.pricing.ensureSeatTypePriced(trx, before.seatTypeCode, async () =>
          this.showtimes.onSaleScreeningDatesByLayout(trx, scoped.layoutId, await this.clock(trx)),
        );
        if (!priced) {
          throw new SeatException(
            'SEAT.MISSING_PRICE',
            `Seat type ${before.seatTypeCode} has no base price for published screenings on sale`,
            'status',
          );
        }
      }

      const after = await seats.updateStatus(id, input.status);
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
