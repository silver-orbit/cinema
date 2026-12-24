import type { RouteGroup } from '@/common/http';
import type { OrderTickets } from '@/modules/orders';
import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { AdminTicketsController } from './http/admin-tickets.controller';
import { adminTicketsRoutes } from './http/admin-tickets.routes';
import { TicketsRepository } from './model/tickets.repository';
import { TicketVerificationService } from './services/ticket-verification.service';
import type { TicketHolders, TicketScreenings, TicketStaff } from './services/tickets.ports';
import { TicketsService } from './services/tickets.service';

export type TicketsModuleDeps = {
  screenings: TicketScreenings;
  staff: TicketStaff;
  rateLimitStore?: RateLimitStore;
};
export type TicketsModule = { routes: RouteGroup[] };

export type TicketsModuleFactory = {
  /** Implements the Orders port that issues and reads tickets. */
  issuance: OrderTickets;
  wire(deps: TicketsModuleDeps): TicketsModule;
};

export function createTicketsModule(db: Db, holders: TicketHolders): TicketsModuleFactory {
  const tickets = new TicketsRepository();
  return {
    issuance: new TicketsService(tickets, holders),
    wire({ screenings, staff, rateLimitStore }: TicketsModuleDeps): TicketsModule {
      const verification = new TicketVerificationService(db, tickets, holders, screenings, staff);
      return {
        routes: [adminTicketsRoutes(new AdminTicketsController(verification), rateLimitStore)],
      };
    },
  };
}
