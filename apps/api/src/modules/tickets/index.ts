export { createTicketsModule, type TicketsModuleDeps } from './tickets.module';
export type { TicketsService } from './services/tickets.service';
export type {
  HolderSeat,
  TicketHolder,
  TicketHolders,
  TicketScreenings,
} from './services/tickets.ports';
export type { TicketVerification, VerifiedTicket, VerifierScope } from './services/tickets.policy';
export {
  formatTicketCode,
  generateTicketCode,
  parseScannedInput,
  toQrPayload,
  type ScannedInput,
} from './services/ticket-code';
export { TicketIssuanceError } from './tickets.errors';
