import { createHmac } from 'node:crypto';
import { expect, it } from 'vitest';
import {
  bookingDetailSchema,
  bookingSummarySchema,
  orderTicketsSchema,
  successResponseSchema,
} from '@repo/contracts';
import {
  bookingLookupOtpEmailSchema,
  bookingTicketEmailSchema,
  paymentAttemptSchema,
  createPaymentBodySchema,
  paymentEventsQuerySchema,
  paymentAttemptsQuerySchema,
  paymentEventAckSchema,
  paymentEventHeadersSchema,
  paymentEventHistorySchema,
  paymentEventSchema,
  reconciliationCaseSchema,
} from '../src';
import {
  booking,
  email,
  event,
  signature,
  timestamp,
  standardBooking,
  standardPayment,
} from './booking.fixture';

it('matches the signed raw payment fixture and ACK', () => {
  const headers = paymentEventHeadersSchema.parse({
    'x-api-key': 'fixture-only',
    'x-event-id': event.eventId,
    'x-timestamp': timestamp,
    'x-signature': signature,
  });
  const signed = createHmac('sha256', 'fixture-only')
    .update(`${timestamp}.${headers['x-event-id']}.${JSON.stringify(event)}`)
    .digest('hex');
  expect(signed).toBe(signature);
  expect(paymentEventSchema.parse(event)).toEqual(event);
  const ack = { eventId: event.eventId, outcome: 'applied', duplicate: false };
  expect(
    successResponseSchema(paymentEventAckSchema).parse({
      success: true,
      message: 'OK',
      data: ack,
      timestamp: booking.ticketsIssuedAt,
    }).data,
  ).toEqual(ack);
  expect(paymentEventAckSchema.safeParse({ ...ack, outcome: 'unknown' }).success).toBe(false);
});
it.each([
  { amount: 0 },
  { amount: 2000000001 },
  { status: 'expired' },
  { status: 'failed' },
  { status: 'paid' },
  { currency: 'USD' },
  { provider: 'payos' },
  { occurredAt: '2026-12-21T12:06:30' },
  { paymentId: undefined },
])('rejects invalid settlement %o', (change) => {
  expect(paymentEventSchema.safeParse({ ...event, ...change }).success).toBe(false);
});
it.each(['expired', 'failed'])('accepts a verified zero receipt for %s', (status) => {
  expect(paymentEventSchema.safeParse({ ...event, status, amount: 0 }).success).toBe(true);
});
it('issues two codes for two physical seats with three places across checkout and email', () => {
  const detail = bookingDetailSchema.parse(booking);
  const message = bookingTicketEmailSchema.parse(email);
  expect(detail.items.reduce((total, item) => total + item.lineAmount, 0)).toBe(event.amount);
  expect(detail.tickets.map((t) => t.maxOccupancy)).toEqual([1, 2]);
  expect(message.tickets.map((t) => t.seatLabel)).toEqual(['A1', 'D5']);
  expect(message.tickets.map((t) => t.qrPayload)).toEqual(detail.tickets.map((t) => t.ticketCode));
  expect(bookingSummarySchema.parse(detail)).not.toHaveProperty('tickets');
  expect(
    bookingDetailSchema.parse({
      ...booking,
      ticketsIssuedAt: null,
      availableActions: [],
      tickets: [],
    }).tickets,
  ).toEqual([]);
});
it('rejects reused codes, mismatched images and invalid OTP', () => {
  const first = email.tickets[0];
  expect(bookingTicketEmailSchema.safeParse({ ...email, tickets: [first, first] }).success).toBe(
    false,
  );
  expect(
    bookingTicketEmailSchema.safeParse({
      ...email,
      tickets: [{ ...first, qrPayload: email.tickets[1].qrPayload }],
    }).success,
  ).toBe(false);
  expect(
    bookingLookupOtpEmailSchema.safeParse({ code: '012345', expiresInMinutes: 10 }).success,
  ).toBe(true);
  expect(bookingLookupOtpEmailSchema.safeParse({ code: '123', expiresInMinutes: 10 }).success).toBe(
    false,
  );
});
it('allows unmatched events but excludes raw gateway details from history', () => {
  const history = {
    eventId: event.eventId,
    orderId: null,
    paymentId: null,
    amount: null,
    currency: null,
    occurredAt: null,
    receivedAt: event.occurredAt,
    reconciliationStatus: 'missing_data',
    reconciliationReason: 'missing_reference',
    relayStatus: 'not_required',
    relayOutcome: null,
  };
  expect(paymentEventHistorySchema.parse(history)).toEqual(history);
  expect(paymentEventHistorySchema.safeParse({ ...history, payload: {} }).success).toBe(false);
  const attempt = {
    paymentId: event.paymentId,
    orderId: event.orderId,
    amount: event.amount,
    status: event.status,
    provider: 'mock',
    providerRefSuffix: null,
    transferNote: 'DH7890123',
    createdAt: booking.createdAt,
    expiresAt: booking.paymentExpiresAt,
  };
  expect(paymentAttemptSchema.parse(attempt)).toEqual(attempt);
  expect(
    paymentAttemptSchema.safeParse({ ...attempt, checkoutUrl: 'https://example.com' }).success,
  ).toBe(false);
});

it('bounds history queries and supports review of unmatched payments', () => {
  expect(paymentEventsQuerySchema.parse({ reconciliationStatus: 'missing_data' })).toEqual({
    page: 1,
    limit: 20,
    reconciliationStatus: 'missing_data',
  });
  expect(paymentAttemptsQuerySchema.safeParse({}).success).toBe(false);
  expect(
    paymentAttemptsQuerySchema.safeParse({ orderId: event.orderId, limit: '101' }).success,
  ).toBe(false);
});

it.each(['pending', 'pending_payment', 'cancelled', 'expired'])(
  'does not expose ticket codes for %s orders',
  (status) => {
    expect(
      bookingDetailSchema.safeParse({ ...booking, status, availableActions: [] }).success,
    ).toBe(false);
  },
);
it('requires issuance and confirmed payment before exposing tickets', () => {
  expect(bookingDetailSchema.safeParse({ ...booking, ticketsIssuedAt: null }).success).toBe(false);
  expect(bookingDetailSchema.safeParse({ ...booking, tickets: [] }).success).toBe(false);
  expect(bookingDetailSchema.safeParse({ ...booking, paidAt: null }).success).toBe(false);
  expect(
    bookingDetailSchema.safeParse({ ...booking, ticketsIssuedAt: null, tickets: [] }).success,
  ).toBe(false);
});

it('rejects two codes for the same seat and incomplete issued sets', () => {
  const [single, couple] = booking.tickets;
  expect(bookingDetailSchema.safeParse({ ...booking, tickets: [single] }).success).toBe(false);
  expect(
    bookingDetailSchema.safeParse({
      ...booking,
      tickets: [single, { ...couple, seatLabel: single.seatLabel }],
    }).success,
  ).toBe(false);
  expect(
    bookingTicketEmailSchema.safeParse({
      ...email,
      tickets: [email.tickets[0], { ...email.tickets[1], seatLabel: 'A1' }],
    }).success,
  ).toBe(false);
  expect(bookingDetailSchema.safeParse({ ...booking, tickets: [couple, single] }).success).toBe(
    true,
  );
});

it('limits checkout and email to eight physical seats regardless of capacity', () => {
  const rows = Array.from('ABCDEFGHJ', (letter, index) => {
    const ticketCode = letter.repeat(16);
    return {
      ...booking.tickets[1],
      seatLabel: `B${index + 1}`,
      ticketId: `68d3804b-dbcc-4383-84b7-b383c2689e8${index}`,
      ticketCode,
      qrPayload: ticketCode,
    };
  });
  for (const size of [8, 9]) {
    const tickets = rows.slice(0, size);
    const checkout = {
      tickets,
      screening: booking.screening,
      ticketsIssuedAt: booking.ticketsIssuedAt,
    };
    const message = {
      ...email,
      tickets: tickets.map(({ seatLabel, ticketCode }) => ({
        seatLabel,
        ticketCode,
        qrPayload: ticketCode,
      })),
    };
    expect(orderTicketsSchema.safeParse(checkout).success).toBe(size === 8);
    expect(bookingTicketEmailSchema.safeParse(message).success).toBe(size === 8);
  }
});

it('keeps a review case distinct from the outcome of a payment event', () => {
  const pending = {
    id: '8e3ac5a7-45fc-41cf-b019-51fe898b2eb0',
    eventId: event.eventId,
    paymentId: event.paymentId,
    orderId: event.orderId,
    reason: 'partial_amount',
    expectedAmount: event.amount,
    receivedAmount: 200000,
    status: 'pending',
    resolution: null,
    note: null,
    resolvedBy: null,
    resolvedAt: null,
    createdAt: event.occurredAt,
  };
  expect(reconciliationCaseSchema.parse(pending)).toEqual(pending);
  expect(reconciliationCaseSchema.safeParse({ ...pending, status: 'resolved' }).success).toBe(
    false,
  );
  expect(reconciliationCaseSchema.safeParse({ ...pending, resolution: 'verified' }).success).toBe(
    false,
  );
  const closed = {
    ...pending,
    status: 'dismissed',
    resolution: 'duplicate',
    resolvedAt: '2026-12-21T12:10:00.000Z',
    resolvedBy: '5304def2-0306-4fd2-a57c-6be1a28729d4',
  };
  expect(reconciliationCaseSchema.parse(closed)).toEqual(closed);
  expect(
    reconciliationCaseSchema.safeParse({ ...closed, resolvedAt: '2026-12-20T12:00:00.000Z' })
      .success,
  ).toBe(false);
});

it('matches a two-seat bill with drinks across checkout, provider and seat deadlines', () => {
  const detail = bookingDetailSchema.parse(standardBooking);
  const payment = createPaymentBodySchema.parse(standardPayment);
  expect(detail.items.reduce((total, item) => total + item.lineAmount, 0)).toBe(payment.amount);
  expect(detail.paymentExpiresAt).toBe(payment.expiresAt);
  expect(Date.parse(payment.providerExpiresAt!) - Date.parse(payment.expiresAt)).toBe(60_000);
  expect(Date.parse(detail.expiresAt) - Date.parse(payment.providerExpiresAt!)).toBe(60_000);
});
