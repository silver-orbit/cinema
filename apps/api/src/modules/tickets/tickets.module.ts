import { TicketsRepository } from './model/tickets.repository';
import { TicketVerificationService } from './services/ticket-verification.service';
import type { TicketHolders, TicketScreenings } from './services/tickets.ports';
import { TicketsService } from './services/tickets.service';

export type TicketsModuleDeps = { holders: TicketHolders; screenings: TicketScreenings };

export function createTicketsModule({ holders, screenings }: TicketsModuleDeps) {
  const tickets = new TicketsRepository();
  return {
    /** Implements the Orders port that issues and reads tickets. */
    issuance: new TicketsService(tickets, holders),
    verification: new TicketVerificationService(tickets, holders, screenings),
  };
}
