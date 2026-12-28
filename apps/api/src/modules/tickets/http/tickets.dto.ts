import { successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import type { CheckedInTicket } from '../services/ticket-verification.service';
import { TICKET_CHECK_RESULTS, type TicketVerification } from '../services/tickets.policy';

export const TICKET_SCAN_RESULTS = [...TICKET_CHECK_RESULTS, 'not_a_ticket', 'not_found'] as const;

const showtimeId = z
  .uuid()
  .toLowerCase()
  .optional()
  .describe('The screening being checked; a ticket for another one is refused.');

export const verifyTicketBodySchema = z.strictObject({
  code: z
    .string()
    .min(1)
    .max(64)
    .describe('Scanned or typed code; spaces, hyphens and letter case are ignored.'),
  showtimeId,
});
export type VerifyTicketBody = z.infer<typeof verifyTicketBodySchema>;

export const checkInTicketBodySchema = z.strictObject({ showtimeId });
export type CheckInTicketBody = z.infer<typeof checkInTicketBodySchema>;

export const scannedTicketDtoSchema = z
  .object({
    ticketId: z.uuid(),
    ticketCodeSuffix: z.string().length(4).describe('Last 4 characters; never the full code.'),
    seatLabel: z.string(),
    seatTypeCode: z.string(),
    maxOccupancy: z.int().describe('How many people this one ticket admits.'),
    screening: z.object({
      showtimeId: z.uuid(),
      movieTitle: z.string(),
      cinemaName: z.string(),
      roomName: z.string(),
      startAt: z.iso.datetime(),
    }),
  })
  .openapi('ScannedTicketDto');

export const verifyTicketDtoSchema = z
  .object({
    result: z.enum(TICKET_SCAN_RESULTS),
    ticket: scannedTicketDtoSchema.nullable().describe('Null for not_a_ticket and not_found.'),
    checkedInAt: z.iso.datetime().nullable().describe('First scan, for already_used.'),
  })
  .openapi('VerifyTicketDto');
export type VerifyTicketDto = z.infer<typeof verifyTicketDtoSchema>;
export const verifyTicketResponseSchema = successResponseSchema(
  verifyTicketDtoSchema,
  'VerifyTicketResponse',
);

export const ticketCheckInDtoSchema = z
  .object({
    ticketId: z.uuid(),
    status: z.literal('checked_in'),
    checkedInAt: z.iso.datetime(),
    checkedInBy: z.object({ id: z.uuid(), fullName: z.string() }),
  })
  .openapi('TicketCheckInDto');
export type TicketCheckInDto = z.infer<typeof ticketCheckInDtoSchema>;
export const ticketCheckInResponseSchema = successResponseSchema(
  ticketCheckInDtoSchema,
  'TicketCheckInResponse',
);

/** A ticket of another cinema and a malformed code read the same as an unknown code. */
export function toVerifyTicketDto(checked: TicketVerification): VerifyTicketDto {
  if (!('ticket' in checked)) {
    const result = checked.result === 'not_a_ticket' ? checked.result : 'not_found';
    return { result, ticket: null, checkedInAt: null };
  }
  const { result, ticket } = checked;
  return {
    result,
    ticket: {
      ticketId: ticket.ticketId,
      ticketCodeSuffix: ticket.ticketCode.slice(-4),
      seatLabel: ticket.seatLabel,
      seatTypeCode: ticket.seatTypeCode,
      maxOccupancy: ticket.maxOccupancy,
      screening: {
        showtimeId: ticket.showtimeId,
        movieTitle: ticket.movieTitle,
        cinemaName: ticket.cinemaName,
        roomName: ticket.roomName,
        startAt: ticket.startAt.toISOString(),
      },
    },
    checkedInAt: ticket.checkedInAt?.toISOString() ?? null,
  };
}

export function toTicketCheckInDto(ticket: CheckedInTicket): TicketCheckInDto {
  return {
    ticketId: ticket.ticketId,
    status: 'checked_in',
    checkedInAt: ticket.checkedInAt.toISOString(),
    checkedInBy: ticket.checkedInBy,
  };
}
