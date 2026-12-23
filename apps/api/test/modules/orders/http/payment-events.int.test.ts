import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { signPaymentEvent, type PaymentEvent } from '@repo/backend';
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
import { createShowtimesModule } from '@/modules/showtimes';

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
  expect(
    (await send({ ...event, eventId: randomUUID(), paymentId: randomUUID() }).expect(200)).body.data
      .outcome,
  ).toBe('review');
  expect(await db('tickets')).toHaveLength(1);
});
it('keeps the original email key through an uncertain acceptance and restart', async () => {
  await send().expect(200);
  const reader = new OrderTicketsService(
    new OrdersRepository(db),
    createTicketsModule({
      holders: new TicketHoldersReader(),
      screenings: createShowtimesModule(db).screenings,
    }).issuance,
  );
  const sendEmail = vi
    .fn()
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({ id: randomUUID() });
  const worker = () => createDeliveryModule(db).wire(reader, { send: sendEmail });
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
it.each(['legacy', 'exact cutoff', 'expired', 'wrong amount', 'released'])(
  'reviews %s with no tickets',
  async (reason) => {
    if (reason === 'legacy') await db('orders').update({ timing_policy: 'legacy' });
    if (reason === 'exact cutoff')
      await db('orders').update({ expires_at: new Date(Date.parse(event.occurredAt) + 60000) });
    if (reason === 'expired') await db('orders').update({ expires_at: at(-1) });
    if (reason === 'wrong amount') await db('orders').update({ total_amount: 205000 });
    if (reason === 'released') await db('order_seats').update({ released_at: at(-1) });
    expect((await send().expect(200)).body.data.outcome).toBe('review');
    expect(await db('tickets')).toHaveLength(0);
  },
);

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
    expect((await pending).body.data.outcome).toBe('review');
    expect(await db('tickets')).toHaveLength(0);
  } finally {
    if (!trx.isCompleted()) await trx.rollback();
  }
});
