import { TicketsRepository } from './model/tickets.repository';
import type { TicketHolders, TicketScreenings } from './services/tickets.ports';
import { TicketsService } from './services/tickets.service';

export type TicketsModuleDeps = { holders: TicketHolders; screenings: TicketScreenings };

export function createTicketsModule(deps?: TicketsModuleDeps) {
  return new TicketsService(new TicketsRepository(), deps?.holders, deps?.screenings);
}
