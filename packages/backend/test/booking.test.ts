import { createHmac } from 'node:crypto';
import { expect, it } from 'vitest';
import { bookingDetailSchema, bookingSummarySchema, successResponseSchema } from '@repo/contracts';
import {
  bookingLookupOtpEmailSchema,
  bookingTicketEmailSchema,
  paymentAttemptSchema,
  paymentEventsQuerySchema,
  paymentAttemptsQuerySchema,
  paymentEventAckSchema,
  paymentEventHeadersSchema,
  paymentEventHistorySchema,
  paymentEventSchema,
} from '../src';
import { booking, email, event, signature, timestamp } from './booking.fixture';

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
it('shares two seat prices and three independent codes across checkout and email', () => {
  const detail = bookingDetailSchema.parse(booking);
  const message = bookingTicketEmailSchema.parse(email);
  expect(detail.items.reduce((total, item) => total + item.lineAmount, 0)).toBe(event.amount);
  expect(message.tickets.map((t) => t.seatLabel)).toEqual(['A1', 'D5 (1/2)', 'D5 (2/2)']);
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
