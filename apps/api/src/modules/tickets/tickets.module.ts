import { TicketsRepository } from './model/tickets.repository';
import { TicketsService } from './services/tickets.service';

export function createTicketsModule() {
  return new TicketsService(new TicketsRepository());
}
