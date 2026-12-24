import { ShowtimeException } from '@/modules/showtimes';
import { toOffset, type Page, type PageQuery } from '@/common/requests';
import type { Db } from '@repo/backend/database';
import type { TicketsRepository } from '../model/tickets.repository';
import {
  compareSeats,
  filterAttendees,
  summarizeAttendance,
  type AttendanceFilter,
  type Attendee,
} from './attendance.policy';
import type { TicketHolders, TicketScreenings } from './tickets.ports';

export type AttendancePage = Page<Attendee> & { summary: ReturnType<typeof summarizeAttendance> };

/** Who holds a ticket for a screening, and who is already in. */
export class AttendanceService {
  constructor(
    private readonly db: Db,
    private readonly tickets: TicketsRepository,
    private readonly holders: TicketHolders,
    private readonly screenings: TicketScreenings,
  ) {}

  /**
   * Reads every ticket of the screening in one snapshot, so the summary always matches the rows.
   * One room bounds the size, so filtering and sorting happen here. `cinemaId: null` is an admin.
   */
  list(
    showtimeId: string,
    cinemaId: string | null,
    query: PageQuery & AttendanceFilter,
  ): Promise<AttendancePage> {
    return this.db.transaction(
      async (trx) => {
        const screening = await this.screenings.findById(trx, showtimeId);
        if (!screening || (cinemaId !== null && screening.cinemaId !== cinemaId))
          throw new ShowtimeException('SHOWTIME.NOT_FOUND', 'Screening not found');

        const guests = await this.holders.guests(trx, showtimeId);
        const bySeat = new Map(guests.map((guest) => [seatKey(guest), guest]));
        const orderIds = [...new Set(guests.map((guest) => guest.orderId))];
        const attendees = (await this.tickets.forOrders(trx, orderIds)).flatMap((ticket) => {
          const guest = bySeat.get(seatKey(ticket));
          if (!guest) return [];
          const { seatLabel, seatTypeCode, customerName, bookingCode } = guest;
          const { ticketId, checkedInAt } = ticket;
          return [{ ticketId, seatLabel, seatTypeCode, customerName, bookingCode, checkedInAt }];
        });

        const found = filterAttendees(attendees, query).sort((a, b) =>
          compareSeats(a.seatLabel, b.seatLabel),
        );
        const { offset, limit } = toOffset(query);
        return {
          items: found.slice(offset, offset + limit),
          page: query.page,
          limit,
          total: found.length,
          summary: summarizeAttendance(attendees),
        };
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  }
}

const seatKey = ({ orderId, seatId }: { orderId: string; seatId: string }) => orderId + seatId;
