import { GUEST_SESSION_COOKIE } from '@/modules/orders/http/order-session';
import type { NewOrder } from '@/modules/orders/model/orders.model';
import { OrdersRepository } from '@/modules/orders/model/orders.repository';
import { priceBill } from '@/modules/orders/services/bill.policy';
import { CANCELLATION_TIERS } from '@/modules/orders/services/cancellation.policy';
import {
  guestOwner,
  newBookingCode,
  newGuestSession,
  orderRequestHash,
} from '@/modules/orders/services/order-identity';
import type { Db } from '@repo/backend/database';
import { randomUUID } from 'node:crypto';
import { createCatalogFixture } from './catalog';

/** Isolated DB fixture shared by order creation, checkout and payment tests. */
export async function createOrderFixture(db: Db) {
  const catalog = await createCatalogFixture(db);
  const showtimeId = randomUUID(),
    seatId = randomUUID(),
    concessionId = randomUUID();
  const startAt = new Date('2099-01-01T12:00:00Z');
  await db('showtimes').insert({
    ...catalog.screening,
    id: showtimeId,
    status: 'published',
    published_at: db.fn.now(),
    sales_open_at: '2025-01-01',
    start_at: startAt,
    end_at: '2099-01-01T13:30:00Z',
    blocked_until: '2099-01-01T13:45:00Z',
    sales_close_at: startAt,
  });
  await db('seats').insert({
    id: seatId,
    layout_id: catalog.layoutId,
    seat_type_code: 'COUPLE',
    row_label: 'A',
    column_number: 1,
    x: 0,
    y: 0,
  });
  await db('concessions').insert({
    id: concessionId,
    type: 'drink',
    code: 'COLA',
    name: 'Cola',
    price: 30000,
  });
  await db('cinema_concessions').insert({
    cinema_id: catalog.cinemaId,
    concession_id: concessionId,
  });
  const contact = { name: 'Test Guest', email: 'guest@example.com' };
  const input = {
    showtimeId,
    seatIds: [seatId],
    concessions: [{ concessionId, quantity: 2 }],
    contact,
  };
  const token = newGuestSession();
  const order: NewOrder = {
    ...guestOwner(token),
    showtimeId,
    cinemaId: catalog.cinemaId,
    cancellationTiers: CANCELLATION_TIERS,
    bookingCode: newBookingCode(),
    idempotencyKey: randomUUID(),
    requestHash: orderRequestHash(input),
    contactName: contact.name,
    contactEmail: contact.email,
    cinemaName: 'Cinema',
    roomName: 'Room',
    movieTitle: 'Movie',
    startAt,
    salesCloseAt: startAt,
    ...priceBill({
      seats: [
        {
          seatId,
          layoutId: catalog.layoutId,
          seatLabel: 'A1',
          seatTypeCode: 'COUPLE',
          maxOccupancy: 2,
          unitAmount: 150000,
        },
      ],
      concessions: [{ concessionId, concessionName: 'Cola', quantity: 2, unitAmount: 30000 }],
    }),
  };
  return { order, token, input };
}

/** Cookie header for a guest session, e.g. `request(app).get(url).set('cookie', guestCookie(token))`. */
export function guestCookie(token: string) {
  return `${GUEST_SESSION_COOKIE}=${token}`;
}

/** Repeatable pending/expired checkout data for #150 and #152, only on isolated test schemas. */
export async function seedCheckout(db: Db, order: NewOrder, status: 'pending' | 'expired') {
  const repo = new OrdersRepository(db);
  return db.transaction(async (trx) => {
    const orders = repo.with(trx);
    const existing = await orders.findRetry(order, order.idempotencyKey);
    if (existing) return existing.id;
    const created = await orders.create(order);
    if (!created) throw new Error('Fixture is past the online booking cutoff');
    if (status === 'expired') {
      await trx('orders')
        .where({ id: created.id })
        .update({
          created_at: trx.raw("now() - interval '6 minutes'"),
          expires_at: trx.raw("now() - interval '1 minute'"),
        });
      await orders.expireForShowtime(order.showtimeId);
    }
    return created.id;
  });
}

/**
 * A paid order on its own catalog, with `extraSeats` more seat lines beside the fixture's
 * couple seat A1. No tickets yet: tests issue them. Shared by #222, #224 and #225.
 */
export async function seedPaidOrder(db: Db, extraSeats = 0) {
  const fixture = await createOrderFixture(db);
  const orderId = await seedCheckout(db, fixture.order, 'pending');
  const [first] = fixture.order.seats;
  if (!first) throw new Error('Fixture has no seat');
  const seatIds = [first.seatId];
  for (let i = 0; i < extraSeats; i++) {
    const seatId = randomUUID();
    await db('seats').insert({
      id: seatId,
      layout_id: first.layoutId,
      seat_type_code: first.seatTypeCode,
      row_label: 'B',
      column_number: i + 1,
      x: i * 2,
      y: 1,
    });
    await db('order_seats').insert({
      order_id: orderId,
      showtime_id: fixture.order.showtimeId,
      seat_id: seatId,
      layout_id: first.layoutId,
      seat_label: `B${i + 1}`,
      seat_type_code: first.seatTypeCode,
      max_occupancy: first.maxOccupancy,
      unit_amount: first.unitAmount,
    });
    seatIds.push(seatId);
  }
  await db('orders')
    .where({ id: orderId })
    .update({
      status: 'paid',
      version: 3,
      created_at: db.raw("now() - interval '8 minutes'"),
      confirmed_at: db.raw("now() - interval '7 minutes'"),
      payment_expires_at: db.raw("now() - interval '2 minutes'"),
      expires_at: db.raw("now() - interval '1 minute'"),
      paid_at: db.raw("now() - interval '6 minutes'"),
    });
  const { cinema_id: cinemaId } = await db('showtimes')
    .where({ id: fixture.order.showtimeId })
    .first<{ cinema_id: string }>('cinema_id');
  return { ...fixture, orderId, seatIds, cinemaId, showtimeId: fixture.order.showtimeId };
}

/** Moves the screening so it starts this many minutes from now and runs 90 minutes. */
export async function moveScreening(db: Db, showtimeId: string, minutes: number) {
  await db.raw(
    `UPDATE showtimes SET start_at = t.s, end_at = t.s + interval '90 minutes',
       blocked_until = t.s + interval '105 minutes', sales_close_at = t.s
     FROM (SELECT date_trunc('minute', now()) + make_interval(mins => ?) AS s) t WHERE id = ?`,
    [minutes, showtimeId],
  );
}
