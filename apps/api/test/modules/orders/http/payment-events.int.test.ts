import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { signPaymentEvent, type PaymentEvent, type PaymentEventAck } from '@repo/backend';
import { orderTicketsSchema } from '@repo/contracts';
import { createTestApp } from '@test/support/helpers';
import { useTestDb } from '@test/support/database';
import { createOrderFixture, guestCookie, seedCheckout } from '@test/support/factories/orders';
import { TicketsService } from '@/modules/tickets/services/tickets.service';
import { TicketEmailRepository } from '@/modules/delivery/model/ticket-email.repository';
import { OrdersRepository } from '@/modules/orders/model/orders.repository';
import { createTicketsModule } from '@/modules/tickets';
import { OrderTicketsService } from '@/modules/orders/services/order-tickets.service';
import { createDeliveryModule } from '@/modules/delivery';
import { TicketHoldersReader } from '@/modules/orders/model/ticket-holders.reader';

const { db } = useTestDb();
const apiKey = randomUUID(),
  secret = randomUUID();
const app = createTestApp({
  db,
  env: { PAYMENT_CALLBACK_KEY: apiKey, PAYMENT_CALLBACK_SECRET: secret },
});
const path = '/api/v1/internal/payment-events';
let token: string;
let event: PaymentEvent;
const at = (seconds: number) => new Date(Date.now() + seconds * 1000);
async function prepare() {
  const fixture = await createOrderFixture(db);
  const id = await seedCheckout(db, fixture.order, 'pending');
  await db('orders')
    .where({ id })
    .update({
      status: 'pending_payment',
      version: 2,
      created_at: at(-400),
      confirmed_at: at(-360),
      payment_expires_at: at(-60),
      expires_at: at(60),
    });
  return { id, token: fixture.token };
}
beforeEach(async () => {
  const order = await prepare();
  token = order.token;
  event = {
    eventId: randomUUID(),
    paymentId: randomUUID(),
    orderId: order.id,
    currency: 'VND',
    status: 'succeeded',
    amount: 210000,
    occurredAt: at(-30).toISOString(),
  };
});
afterEach(() => {
  vi.restoreAllMocks();
});
function send(input = event, offset = 0, signingSecret: string = secret, headerId = input.eventId) {
  const timestamp = String(Math.floor(Date.now() / 1000) + offset);
  const raw = JSON.stringify(input);
  return request(app)
    .post(path)
    .set('content-type', 'application/json')
    .set('x-api-key', apiKey)
    .set('x-event-id', headerId)
    .set('x-timestamp', timestamp)
    .set('x-signature', signPaymentEvent(signingSecret, timestamp, headerId, Buffer.from(raw)))
    .send(raw);
}
it('authenticates before writing and rejects mismatched event IDs', async () => {
  await send(event, 0, 'wrong').expect(401);
  await send(event, -301).expect(401);
  await send(event, 0, secret, randomUUID()).expect(400);
  expect(await db('payment_events')).toHaveLength(0);
  await send(event, 300).expect(200);
});
it('rejects a wrong or missing API key even with a valid signature', async () => {
  await send().set('x-api-key', randomUUID()).expect(401);
  await send().unset('x-api-key').expect(401);
  expect(await db('payment_events')).toHaveLength(0);
  expect(await db('orders').pluck('status')).toEqual(['pending_payment']);
});
it('issues once for concurrent callbacks and makes the saved tickets readable to the owner', async () => {
  const url = '/api/v1/orders/' + event.orderId;
  const read = () =>
    request(app)
      .get(url + '/tickets')
      .set('cookie', guestCookie(token));
  expect((await read().expect(200)).body.data.tickets).toEqual([]);
  const results = await Promise.all([send(), send()]);
  expect(results.map((r) => Boolean(r.body.data.duplicate)).sort()).toEqual([false, true]);
  for (const r of results) expect(r.body.data.outcome).toBe('applied');
  expect(await db('orders').pluck('version')).toEqual([3]);
  expect(await db('ticket_email_requests')).toHaveLength(1);
  const bill = await request(app).get(url).set('cookie', guestCookie(token)).expect(200);
  expect(bill.body.data.availableActions).toEqual(['view_tickets']);
  expect(bill.body.data).not.toHaveProperty('tickets');
  const response = await read().expect(200);
  const detail = orderTicketsSchema.parse(response.body.data);
  expect(detail.tickets).toHaveLength(1);
  expect(detail.tickets[0]?.qrPayload).toHaveLength(16);
  expect(response.headers['cache-control']).toBe('no-store');
  await request(app)
    .get(url + '/tickets')
    .expect(404);
  await db('orders').update({ expires_at: at(-1) });
  expect((await send().expect(200)).body.data.duplicate).toBe(true);
  await send({ ...event, amount: 1 } as PaymentEvent).expect(409);
  expect(await db('tickets')).toHaveLength(1);
});
it('keeps the original email key through an uncertain acceptance and restart', async () => {
  await send().expect(200);
  const reader = new OrderTicketsService(
    new OrdersRepository(db),
    createTicketsModule(db, new TicketHoldersReader()).issuance,
  );
  const sendEmail = vi
    .fn()
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({ id: randomUUID() });
  const worker = () =>
    createDeliveryModule(db).wire({
      tickets: reader,
      refundOrders: { forRefundMail: async () => undefined },
      refunds: { isAwaitingAccount: async () => false },
      mailer: { send: sendEmail },
    }).ticketDelivery;
  await worker().runBatch();
  await db('ticket_email_requests').update({ next_attempt_at: at(-1) });
  await Promise.all([worker().runBatch(), worker().runBatch()]);
  expect(sendEmail).toHaveBeenCalledTimes(2);
  expect(sendEmail.mock.calls[0]).toEqual(sendEmail.mock.calls[1]);
  expect(await db('ticket_email_requests').pluck('status')).toEqual(['accepted']);
});
it.each(['missing ticket', 'queue failure'])('rolls back every write after a %s', async (mode) => {
  if (mode === 'missing ticket')
    vi.spyOn(TicketsService.prototype, 'issueForOrder').mockResolvedValueOnce([]);
  else
    vi.spyOn(TicketEmailRepository.prototype, 'enqueueInitial').mockRejectedValueOnce(
      new Error('write failed'),
    );
  await send().expect(500);
  expect(await db('orders').pluck('status')).toEqual(['pending_payment']);
  for (const table of ['tickets', 'payment_events', 'ticket_email_requests'])
    expect(await db(table)).toHaveLength(0);
  await send().expect(200);
});
it('does not release seats on a failed attempt', async () => {
  const result = await send({ ...event, status: 'failed', amount: 0 }).expect(200);
  expect(result.body.data.outcome).toBe('ignored');
  expect(await db('orders').pluck('status')).toEqual(['pending_payment']);
  expect(await db('order_seats').pluck('released_at')).toEqual([null]);
});

const outcomeOf = async (input = event) =>
  (await send(input).expect(200)).body.data.outcome as PaymentEventAck['outcome'];
const reasons = () => db('payment_events').orderBy('processed_at').pluck<string[]>('reason');

it.each([
  ['outside_payment_window', () => db('orders').update({ timing_policy: 'legacy' })],
  ['amount_mismatch', () => db('orders').update({ total_amount: 205000 })],
  ['unknown_order', () => (event = { ...event, orderId: randomUUID() })],
])('leaves %s to an admin, with no ticket or refund', async (reason, change) => {
  await change();
  expect(await outcomeOf()).toBe('review');
  expect(await reasons()).toEqual([reason]);
  for (const table of ['tickets', 'refunds', 'ticket_email_requests'])
    expect(await db(table)).toHaveLength(0);
});

it('accepts money sent in the last minute of the hold', async () => {
  await db('orders').update({ expires_at: at(30) });
  expect(await outcomeOf({ ...event, occurredAt: at(-1).toISOString() })).toBe('applied');
  expect(await db('tickets')).toHaveLength(1);
});

it.each([
  ['ahead of', 30],
  ['behind', -390],
])('accepts a provider clock %s the database and keeps valid times', async (_, seconds) => {
  const input = { ...event, occurredAt: at(seconds).toISOString() };
  expect(await outcomeOf(input)).toBe('applied');
  const order = await db('orders').first<{ paid_at: Date; confirmed_at: Date; updated_at: Date }>();
  expect(order!.paid_at.getTime()).toBeGreaterThanOrEqual(order!.confirmed_at.getTime());
  expect(order!.paid_at.getTime()).toBeLessThanOrEqual(order!.updated_at.getTime());
  const saved = await db('payment_events').first<{ occurred_at: Date }>('occurred_at');
  expect(saved!.occurred_at.toISOString()).toBe(input.occurredAt);
});

const cancelOrder = () =>
  db('orders').update({ status: 'cancelled', cancelled_at: db.raw('clock_timestamp()') });

it.each([
  ['order_expired', () => db('orders').update({ expires_at: at(-1) })],
  ['order_cancelled', cancelOrder],
  ['seats_released', () => db('order_seats').update({ released_at: at(-1) })],
] as const)('returns the whole payment once when %s', async (reason, change) => {
  await change();
  const results = await Promise.all([send(), send()]);
  expect(results.map((r) => String(r.body.data.outcome))).toEqual([
    'refund_pending',
    'refund_pending',
  ]);
  expect(await reasons()).toEqual([reason]);
  const { cinema_id } = await db('orders').first<{ cinema_id: string }>('cinema_id');
  const [refund, ...others] = await db('refunds').select<{ id: string }[]>();
  expect(others).toEqual([]);
  expect(refund).toMatchObject({
    order_id: event.orderId,
    cinema_id,
    source: 'late_payment',
    payment_event_id: event.eventId,
    status: 'awaiting_account',
    amount: 210000,
    percent: 100,
    bank_bin: null,
  });
  expect(await db('tickets')).toHaveLength(0);
  expect(await db('ticket_email_requests').select('kind', 'refund_id', 'data')).toEqual([
    {
      kind: 'refund-account-needed',
      refund_id: refund?.id,
      data: {
        amount: 210000,
        percent: 100,
        accountNumberMasked: null,
        reason: null,
        latePaymentReason: reason,
        transactionRef: null,
      },
    },
  ]);
});

it('refunds money that is still being applied when the hold ends', async () => {
  await db('orders').update({ expires_at: at(-1) });
  vi.spyOn(OrdersRepository.prototype, 'now').mockResolvedValue(at(-30));
  expect(await outcomeOf()).toBe('refund_pending');
  expect(await reasons()).toEqual(['order_expired']);
  expect(await db('orders').pluck('paid_at')).toEqual([null]);
  expect(await db('tickets')).toHaveLength(0);
});

it('decides with the time after its locks, not when the callback arrived', async () => {
  await db('orders').update({ expires_at: at(1) });
  const markPaid = vi.spyOn(OrdersRepository.prototype, 'markPaid');
  const trx = await db.transaction();
  let pending: Promise<PaymentEventAck['outcome']>;
  try {
    await trx('showtimes').forUpdate().first();
    pending = outcomeOf();
    await trx.raw('SELECT pg_sleep_until(expires_at) FROM orders');
  } finally {
    await trx.rollback();
  }
  expect(await pending).toBe('refund_pending');
  expect(markPaid).not.toHaveBeenCalled();
});

it('still refunds after the screening was cancelled', async () => {
  await db('orders').update({ status: 'expired', expires_at: at(-1) });
  await db('showtimes').update({
    status: 'cancelled',
    cancelled_at: db.fn.now(),
    cancel_reason: 'other',
  });
  expect(await outcomeOf()).toBe('refund_pending');
});

it('keeps the tickets of the first link and refunds the second one', async () => {
  const second = { ...event, eventId: randomUUID(), paymentId: randomUUID() };
  const outcomes = await Promise.all([outcomeOf(), outcomeOf(second)]);
  expect(outcomes.sort()).toEqual(['applied', 'refund_pending']);
  expect(await db('orders').pluck('status')).toEqual(['paid']);
  expect(await db('tickets')).toHaveLength(1);
  expect(await db('refunds').pluck('amount')).toEqual([210000]);
  const mail = db('ticket_email_requests').where({ kind: 'refund-account-needed' });
  expect(await mail.pluck('data')).toEqual([
    expect.objectContaining({ latePaymentReason: 'additional_payment' }),
  ]);
});

it.each(['applied', 'refund_pending'])(
  'never settles one link twice after it was %s',
  async (first) => {
    if (first === 'refund_pending') await db('orders').update({ expires_at: at(-1) });
    expect(await outcomeOf()).toBe(first);
    expect(await outcomeOf({ ...event, eventId: randomUUID() })).toBe('review');
    expect(await reasons()).toContain('duplicate_settlement');
    expect(await db('refunds')).toHaveLength(first === 'applied' ? 0 : 1);
  },
);

it('refunds a second link in full after the customer cancelled the paid order', async () => {
  expect(await outcomeOf()).toBe('applied');
  await cancelOrder();
  await db('order_seats').update({ released_at: db.raw('clock_timestamp()') });
  const { cinema_id } = await db('orders').first<{ cinema_id: string }>('cinema_id');
  await db('refunds').insert({
    order_id: event.orderId,
    cinema_id,
    source: 'cancellation',
    status: 'requested',
    amount: 168000,
    percent: 80,
    bank_bin: '970436',
    account_number: '0123456789',
    account_name: 'NGUYEN VAN AN',
  });
  // A late replay of the first link changes nothing.
  expect((await send().expect(200)).body.data).toMatchObject({
    outcome: 'applied',
    duplicate: true,
  });
  const second = { ...event, eventId: randomUUID(), paymentId: randomUUID() };
  expect(await outcomeOf(second)).toBe('refund_pending');
  expect(await db('refunds').orderBy('created_at').select('source', 'amount')).toEqual([
    { source: 'cancellation', amount: 168000 },
    { source: 'late_payment', amount: 210000 },
  ]);
});

it('writes neither the event nor the refund when queueing its mail fails', async () => {
  await db('orders').update({ expires_at: at(-1) });
  vi.spyOn(TicketEmailRepository.prototype, 'enqueueRefund').mockRejectedValueOnce(
    new Error('write failed'),
  );
  await send().expect(500);
  for (const table of ['payment_events', 'refunds', 'ticket_email_requests'])
    expect(await db(table)).toHaveLength(0);
  expect(await outcomeOf()).toBe('refund_pending');
});

it('does not grant a second order the same payment, even for different screenings', async () => {
  const original = await db('orders')
    .where({ id: event.orderId })
    .first<{ showtime_id: string }>('showtime_id');
  const next = randomUUID(),
    nextShow = randomUUID();
  await db.raw(
    `INSERT INTO showtimes (id,cinema_id,room_id,layout_id,movie_id,movie_version_id,start_at,duration_minutes,preroll_minutes,end_at,blocked_until,sales_open_at,sales_close_at,status,published_at)
 SELECT ?,cinema_id,room_id,layout_id,movie_id,movie_version_id,start_at+interval '1 day',duration_minutes,preroll_minutes,end_at+interval '1 day',blocked_until+interval '1 day',sales_open_at,sales_close_at+interval '1 day',status,published_at FROM showtimes WHERE id=?`,
    [nextShow, original!.showtime_id],
  );
  await db.raw(
    `INSERT INTO orders SELECT (jsonb_populate_record(null::orders, to_jsonb(o) || jsonb_build_object('id',?::uuid,'showtime_id',?::uuid,'booking_code','ABCDEFGHJK','idempotency_key',gen_random_uuid()))).* FROM orders o WHERE id=?`,
    [next, nextShow, event.orderId],
  );
  await db.raw(
    `INSERT INTO order_seats SELECT (jsonb_populate_record(null::order_seats,to_jsonb(s) ||jsonb_build_object('order_id',?::uuid,'showtime_id',?::uuid))).* FROM order_seats s WHERE order_id=?`,
    [next, nextShow, event.orderId],
  );
  const outcomes = await Promise.all([
    send(),
    send({ ...event, orderId: next, eventId: randomUUID() }),
  ]);
  expect(outcomes.map((r) => String(r.body.data.outcome)).sort()).toEqual(['applied', 'review']);
  expect(await db('tickets')).toHaveLength(1);
});

it('rechecks expiration after a cleanup worker wins the screening lock', async () => {
  const trx = await db.transaction();
  try {
    await trx('showtimes').forUpdate().first();
    const pending = Promise.resolve(send());
    await trx('orders').update({ expires_at: at(-1) });
    const row = await trx('orders').first<{ showtime_id: string }>('showtime_id');
    await new OrdersRepository(db).with(trx).expireForShowtime(row!.showtime_id);
    await trx.commit();
    expect((await pending).body.data.outcome).toBe('refund_pending');
    expect(await db('tickets')).toHaveLength(0);
  } finally {
    if (!trx.isCompleted()) await trx.rollback();
  }
});
