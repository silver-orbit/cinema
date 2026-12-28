import { successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import {
  bookingLookupSchema,
  checkoutSchema,
  ORDER_STATUSES,
  ticketSchema,
  type Checkout,
} from '@repo/contracts';
import type { OrderSnapshot } from '../model/orders.model';
import type {
  CollectedConcessions,
  CounterOrder,
  PrintableTickets,
} from '../services/counter.service';

const bookingCode = bookingLookupSchema.shape.bookingCode.unwrap();
const screening = checkoutSchema.shape.screening;

export const lookupCounterOrderBodySchema = z.strictObject({ bookingCode });
export type LookupCounterOrderBody = z.infer<typeof lookupCounterOrderBodySchema>;

const staffMemberSchema = z.object({ id: z.uuid(), fullName: z.string() });

export const counterOrderDtoSchema = z
  .object({
    orderId: z.uuid(),
    bookingCode,
    status: z.enum(ORDER_STATUSES),
    screening,
    seats: z.array(
      z.object({
        seatLabel: z.string(),
        seatTypeCode: z.string(),
        maxOccupancy: z.int(),
        checkedInAt: z.iso.datetime().nullable(),
      }),
    ),
    concessions: z.array(z.object({ label: z.string(), quantity: z.int() })),
    concessionsCollectedAt: z.iso.datetime().nullable(),
    concessionsCollectedBy: staffMemberSchema.nullable(),
    canPrintTickets: z.boolean().describe('Paid, with at least one ticket not used yet.'),
    canCollectConcessions: z.boolean().describe('Whether a hand-over would succeed right now.'),
  })
  .openapi('CounterOrderDto');
export type CounterOrderDto = z.infer<typeof counterOrderDtoSchema>;
export const counterOrderResponseSchema = successResponseSchema(
  counterOrderDtoSchema,
  'CounterOrderResponse',
);

export const printableTicketsDtoSchema = z
  .object({ bookingCode, screening, tickets: z.array(ticketSchema) })
  .openapi('PrintableTicketsDto');
export type PrintableTicketsDto = z.infer<typeof printableTicketsDtoSchema>;
export const printableTicketsResponseSchema = successResponseSchema(
  printableTicketsDtoSchema,
  'PrintableTicketsResponse',
);

export const concessionCollectionDtoSchema = z
  .object({
    orderId: z.uuid(),
    concessionsCollectedAt: z.iso.datetime(),
    concessionsCollectedBy: staffMemberSchema,
  })
  .openapi('ConcessionCollectionDto');
export type ConcessionCollectionDto = z.infer<typeof concessionCollectionDtoSchema>;
export const concessionCollectionResponseSchema = successResponseSchema(
  concessionCollectionDtoSchema,
  'ConcessionCollectionResponse',
);

function toScreening(order: OrderSnapshot & { showtimeId: string }): Checkout['screening'] {
  const { showtimeId, movieTitle, cinemaName, roomName, startAt } = order;
  return { showtimeId, movieTitle, cinemaName, roomName, startAt: startAt.toISOString() };
}

/** What the counter needs; never the customer's name or email, nor a ticket code. */
export function toCounterOrderDto(found: CounterOrder): CounterOrderDto {
  const { order, checkedInAt } = found;
  return {
    orderId: order.id,
    bookingCode: order.bookingCode,
    status: order.status,
    screening: toScreening(order),
    seats: order.seats.map(({ seatId, seatLabel, seatTypeCode, maxOccupancy }) => ({
      seatLabel,
      seatTypeCode,
      maxOccupancy,
      checkedInAt: checkedInAt.get(seatId)?.toISOString() ?? null,
    })),
    concessions: order.concessions.map(({ concessionName, quantity }) => ({
      label: concessionName,
      quantity,
    })),
    concessionsCollectedAt: order.concessionsCollectedAt?.toISOString() ?? null,
    concessionsCollectedBy: found.concessionsCollectedBy,
    canPrintTickets: found.canPrintTickets,
    canCollectConcessions: found.canCollectConcessions,
  };
}

export function toPrintableTicketsDto(issued: PrintableTickets): PrintableTicketsDto {
  return { bookingCode: issued.bookingCode, screening: issued.screening, tickets: issued.tickets };
}

export function toConcessionCollectionDto(done: CollectedConcessions): ConcessionCollectionDto {
  return {
    orderId: done.orderId,
    concessionsCollectedAt: done.collectedAt.toISOString(),
    concessionsCollectedBy: done.collectedBy,
  };
}
