import { expect, it } from 'vitest';
import {
  bookingLookupSchema,
  verifyBookingLookupSchema,
  ticketSchema,
  resendTicketsHeadersSchema,
  ticketEmailReceiptSchema,
  orderTicketsSchema,
} from '../src';

const email = 'guest@example.com';
it('looks up by normalized email with an optional booking filter', () => {
  expect(bookingLookupSchema.parse({ email: ' Guest@EXAMPLE.com ' })).toEqual({ email });
  expect(bookingLookupSchema.parse({ email, bookingCode: '7kdm3rxn8t' }).bookingCode).toBe(
    '7KDM3RXN8T',
  );
  expect(verifyBookingLookupSchema.parse({ email, code: '012345' }).code).toBe('012345');
});
it.each([
  { bookingCode: '7KDM3RXN8T' },
  { email: 'bad' },
  { email, bookingCode: '123' },
  { email, userId: 'other' },
])('rejects invalid lookup %o', (input) => {
  expect(bookingLookupSchema.safeParse(input).success).toBe(false);
});
const code = '7KDMP3RXN8TVW2HF';
const ticket = {
  ticketId: '68d3804b-dbcc-4383-84b7-b383c2689e86',
  seatLabel: 'D5',
  seatTypeCode: 'COUPLE',
  maxOccupancy: 2,
  status: 'issued',
  ticketCode: code,
  qrPayload: code,
  issuedAt: '2026-12-21T12:06:31.000Z',
};
it.each(['checked_in', 'cancelled'])('requires redaction for %s', (status) => {
  expect(ticketSchema.safeParse({ ...ticket, status }).success).toBe(false);
  expect(
    ticketSchema.parse({ ...ticket, status, ticketCode: null, qrPayload: null }).ticketCode,
  ).toBeNull();
});
it.each([
  { maxOccupancy: 5 },
  { maxOccupancy: 0 },
  { qrPayload: null },
  { ticketCode: 'invalid' },
  { qrPayload: 'ABCDEFGHJKLMNPQR' },
])('rejects inconsistent ticket %o', (change) => {
  expect(ticketSchema.safeParse({ ...ticket, ...change }).success).toBe(false);
});

it('accepts a resend key and receipt but rejects a checkout ID as a receipt', () => {
  const requestId = ticket.ticketId;
  expect(resendTicketsHeadersSchema.parse({ 'idempotency-key': requestId.toUpperCase() })).toEqual({
    'idempotency-key': requestId,
  });
  expect(resendTicketsHeadersSchema.safeParse({}).success).toBe(false);
  expect(ticketEmailReceiptSchema.safeParse({ orderId: requestId }).success).toBe(false);
  expect(ticketEmailReceiptSchema.parse({ requestId })).toEqual({ requestId });
});

it('returns either a waiting result or the issued tickets at checkout', () => {
  const waiting = {
    screening: {
      showtimeId: ticket.ticketId,
      cinemaName: 'Cinema',
      roomName: 'Room',
      movieTitle: 'Movie',
      startAt: ticket.issuedAt,
    },
    ticketsIssuedAt: null,
    tickets: [],
  };
  expect(orderTicketsSchema.parse(waiting)).toEqual(waiting);
  expect(orderTicketsSchema.safeParse({ ...waiting, tickets: [ticket] }).success).toBe(false);
  expect(
    orderTicketsSchema.parse({ ...waiting, tickets: [ticket], ticketsIssuedAt: ticket.issuedAt })
      .tickets,
  ).toHaveLength(1);
});

it.each([2, 3, 4])('accepts a single QR for a seat with capacity %i', (maxOccupancy) => {
  const result = {
    screening: {
      showtimeId: ticket.ticketId,
      cinemaName: 'Cinema',
      roomName: 'Room',
      movieTitle: 'Movie',
      startAt: ticket.issuedAt,
    },
    ticketsIssuedAt: ticket.issuedAt,
    tickets: [{ ...ticket, maxOccupancy }],
  };
  expect(orderTicketsSchema.parse(result).tickets).toHaveLength(1);
  const other = 'ABCDEFGHJKLMNPQR';
  expect(
    orderTicketsSchema.safeParse({
      ...result,
      tickets: [
        ...result.tickets,
        {
          ...ticket,
          maxOccupancy,
          ticketId: '68d3804b-dbcc-4383-84b7-b383c2689e87',
          ticketCode: other,
          qrPayload: other,
        },
      ],
    }).success,
  ).toBe(false);
});
