import { CANCELLATION_TIERS } from '@/modules/orders/services/cancellation.policy';
import {
  guestOwner,
  newBookingCode,
  newGuestSession,
} from '@/modules/orders/services/order-identity';
import type { Db } from '@repo/backend/database';
import { createHash, randomUUID } from 'node:crypto';
import { createCatalogFixture } from './catalog';

/**
 * Early seat-grid fixture shared with #130:
 * - Room has retired v1 layout attached to a published screening, plus a newer published v2 layout.
 * - v1 contains single (STANDARD), double (COUPLE), triple (TRIPLE), and inactive (broken) seats.
 */
export async function createScreeningSeatGridFixture(db: Db) {
  const catalog = await createCatalogFixture(db);
  await db('rooms').where({ id: catalog.roomId }).update({ status: 'active' });
  await db('movies').where({ id: catalog.movieId }).update({
    status: 'published',
    duration_minutes: 90,
    release_date: '2026-01-01',
    age_rating: 'T13',
    poster_url: 'https://img.example/p.jpg',
  });
  await db('seat_types')
    .insert([
      { code: 'STANDARD', name: 'Standard', width: 1, max_occupancy: 1 },
      { code: 'COUPLE', name: 'Couple', width: 2, max_occupancy: 2 },
      { code: 'TRIPLE', name: 'Triple', width: 3, max_occupancy: 3 },
    ])
    .onConflict('code')
    .ignore();

  const retiredLayoutId = catalog.layoutId;
  const newerLayoutId = randomUUID();
  await db('room_layouts')
    .where({ id: retiredLayoutId })
    .update({ status: 'retired', updated_at: db.fn.now() });
  await db('room_layouts').insert({
    id: newerLayoutId,
    room_id: catalog.roomId,
    version: 2,
    status: 'published',
    published_at: db.fn.now(),
    grid_rows: 6,
    grid_cols: 10,
  });

  const singleSeatId = randomUUID();
  const coupleSeatId = randomUUID();
  const tripleSeatId = randomUUID();
  const inactiveSeatId = randomUUID();
  const newerSeatId = randomUUID();

  await db('seats').insert([
    {
      id: singleSeatId,
      layout_id: retiredLayoutId,
      seat_type_code: 'STANDARD',
      row_label: 'A',
      column_number: 1,
      x: 0,
      y: 0,
      status: 'active',
    },
    {
      id: coupleSeatId,
      layout_id: retiredLayoutId,
      seat_type_code: 'COUPLE',
      row_label: 'A',
      column_number: 2,
      x: 1,
      y: 0,
      status: 'active',
    },
    {
      id: tripleSeatId,
      layout_id: retiredLayoutId,
      seat_type_code: 'TRIPLE',
      row_label: 'A',
      column_number: 3,
      x: 3,
      y: 0,
      status: 'active',
    },
    {
      id: inactiveSeatId,
      layout_id: retiredLayoutId,
      seat_type_code: 'STANDARD',
      row_label: 'B',
      column_number: 1,
      x: 0,
      y: 1,
      status: 'inactive',
    },
    {
      id: newerSeatId,
      layout_id: newerLayoutId,
      seat_type_code: 'STANDARD',
      row_label: 'A',
      column_number: 1,
      x: 0,
      y: 0,
      status: 'active',
    },
  ]);

  const showtimeId = randomUUID();
  const startAt = new Date('2099-01-01T12:00:00Z');
  await db('showtimes').insert({
    ...catalog.screening,
    id: showtimeId,
    layout_id: retiredLayoutId,
    status: 'published',
    published_at: db.fn.now(),
    sales_open_at: '2025-01-01',
    start_at: startAt,
    end_at: '2099-01-01T13:30:00Z',
    blocked_until: '2099-01-01T13:45:00Z',
    sales_close_at: startAt,
  });

  return {
    ...catalog,
    showtimeId,
    retiredLayoutId,
    newerLayoutId,
    seats: {
      singleSeatId,
      coupleSeatId,
      tripleSeatId,
      inactiveSeatId,
      newerSeatId,
    },
  };
}

export async function insertOrderForSeat(
  db: Db,
  showtimeId: string,
  layoutId: string,
  seatId: string,
  options: {
    status: 'pending' | 'pending_payment' | 'paid' | 'expired' | 'cancelled';
    createdAt?: Date;
    expiresAt: Date;
    confirmedAt?: Date | null;
    paymentExpiresAt?: Date | null;
    paidAt?: Date | null;
    releasedAt?: Date | null;
  },
) {
  const orderId = randomUUID();
  const createdAt = options.createdAt ?? new Date(options.expiresAt.getTime() - 300_000);
  const { guestSessionHash } = guestOwner(newGuestSession());
  const requestHash = createHash('sha256').update(orderId).digest('hex');

  await db('orders').insert({
    id: orderId,
    booking_code: newBookingCode(),
    showtime_id: showtimeId,
    cinema_id: db('showtimes').where({ id: showtimeId }).select('cinema_id'),
    user_id: null,
    guest_session_hash: guestSessionHash,
    contact_name: 'Private Guest',
    contact_email: 'private@example.com',
    cinema_name: 'Cinema',
    room_name: 'Room',
    movie_title: 'Movie',
    start_at: new Date('2099-01-01T12:00:00Z'),
    status: options.status,
    total_amount: 100000,
    cancellation_tiers: JSON.stringify(CANCELLATION_TIERS),
    idempotency_key: randomUUID(),
    request_hash: requestHash,
    created_at: createdAt,
    updated_at: createdAt,
    expires_at: options.expiresAt,
    confirmed_at: options.confirmedAt ?? null,
    payment_expires_at: options.paymentExpiresAt ?? null,
    paid_at: options.paidAt ?? null,
  });
  await db('order_seats').insert({
    order_id: orderId,
    showtime_id: showtimeId,
    seat_id: seatId,
    layout_id: layoutId,
    seat_label: 'A01',
    seat_type_code: 'STANDARD',
    max_occupancy: 1,
    unit_amount: 100000,
    released_at: options.releasedAt ?? null,
  });
  return orderId;
}
