import type { RouteGroup } from '@/common/http';
import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { AdminAttendanceController } from './http/admin-attendance.controller';
import { adminAttendanceRoutes } from './http/admin-attendance.routes';
import { AdminTicketsController } from './http/admin-tickets.controller';
import { adminTicketsRoutes } from './http/admin-tickets.routes';
import { TicketsRepository } from './model/tickets.repository';
import { AttendanceService } from './services/attendance.service';
import { TicketVerificationService } from './services/ticket-verification.service';
import type { TicketHolders, TicketScreenings, TicketStaff } from './services/tickets.ports';
import { TicketsService } from './services/tickets.service';

export type TicketsModuleDeps = {
  screenings: TicketScreenings;
  staff: TicketStaff;
  rateLimitStore?: RateLimitStore;
};
export type TicketsModule = { routes: RouteGroup[] };

export function createTicketsModule(db: Db, holders: TicketHolders) {
  const tickets = new TicketsRepository();
  return {
    /** Implements the Orders port that issues and reads tickets. */
    issuance: new TicketsService(tickets, holders),
    wire({ screenings, staff, rateLimitStore }: TicketsModuleDeps): TicketsModule {
      const verification = new TicketVerificationService(db, tickets, holders, screenings, staff);
      const attendance = new AttendanceService(db, tickets, holders, screenings);
      return {
        routes: [
          adminTicketsRoutes(new AdminTicketsController(verification), rateLimitStore),
          adminAttendanceRoutes(new AdminAttendanceController(attendance)),
        ],
      };
    },
  };
}
