import { AccessTokenService } from '@/common/auth';
import { newBookingCode } from '@/modules/orders/services/order-identity';
import type { Db } from '@repo/backend/database';
import { createOrderFixture } from '@test/support/factories/orders';
import { makeUserRow } from '@test/support/factories/users';
import { testConfig } from '@test/support/helpers';
import { randomInt, randomUUID } from 'node:crypto';

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const MINUTE = 60;

export type HistoryOrderKind = 'pending' | 'stale_payment' | 'paid' | 'cancelled';
export type HistoryOwner = { userId: string } | { guestSessionHash: string };

/**
 * Order history data for #224 and #225: customers with live or logged-out sessions, and orders of any
 * owner inserted straight into the tables, so one owner can hold many orders on one screening.
 * Call once per test, after the isolated schema is reset.
 */
export async function createHistoryFixture(db: Db) {
  const fixture = await createOrderFixture(db);
  let column = 1;
  // Database time when the fixture was built; every inserted time is relative to it.
  const { rows } = await db.raw<{ rows: { now: Date }[] }>('select now() as now');
  const base = rows[0]!.now.getTime();
  const showtime = await db('showtimes')
    .where({ id: fixture.order.showtimeId })
    .first<{ layout_id: string }>('layout_id');
  const layoutId = showtime.layout_id;

  /** A throwaway code in the ticket format; never a real one. */
  const fakeTicketCode = () =>
    Array.from({ length: 16 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  const at = (seconds: number) => new Date(base + seconds * 1000);

  async function customer(sessionState: 'live' | 'logged_out' = 'live') {
    const user = makeUserRow();
    await db('users').insert({ ...user, role: 'customer' });
    const sessionId = randomUUID();
    const later = new Date(Date.now() + 600_000);
    await db('auth_sessions').insert({
      id: sessionId,
      user_id: user.id,
      remember: false,
      last_refreshed_at: new Date(),
      idle_expires_at: later,
      absolute_expires_at: later,
      ...(sessionState === 'logged_out' && { revoked_at: new Date(), revoked_reason: 'logout' }),
    });
    const jwt = await new AccessTokenService(testConfig().auth.jwt).issue({
      userId: user.id,
      sessionId,
      role: 'customer',
    });
    return { userId: user.id, email: user.email, sessionId, authorization: `Bearer ${jwt}` };
  }

  /**
   * Inserts an order straight into the tables so one account can hold many orders on one screening.
   * Times are seconds from now; every row satisfies the order constraints.
   */
  async function placeOrder(
    owner: HistoryOwner,
    kind: HistoryOrderKind,
    opts: { createdAt?: number; seats?: number; email?: string; id?: string } = {},
  ) {
    const id = opts.id ?? randomUUID();
    const bookingCode = newBookingCode();
    const created = opts.createdAt ?? -10 * MINUTE;
    const times: Record<HistoryOrderKind, Record<string, unknown>> = {
      pending: { status: 'pending', version: 1, expires_at: at(3 * MINUTE) },
      stale_payment: {
        status: 'pending_payment',
        version: 2,
        confirmed_at: at(created + 60),
        payment_expires_at: at(created + 6 * MINUTE),
        expires_at: at(created + 7 * MINUTE),
      },
      paid: {
        status: 'paid',
        version: 3,
        confirmed_at: at(created + 60),
        payment_expires_at: at(created + 6 * MINUTE),
        expires_at: at(created + 7 * MINUTE),
        paid_at: at(created + 2 * MINUTE),
      },
      cancelled: {
        status: 'cancelled',
        version: 2,
        expires_at: at(created + 3 * MINUTE),
        cancelled_at: at(created + 60),
      },
    };
    const seatCount = opts.seats ?? 1;
    await db('orders').insert({
      id,
      booking_code: bookingCode,
      showtime_id: fixture.order.showtimeId,
      cinema_id: fixture.order.cinemaId,
      user_id: 'userId' in owner ? owner.userId : null,
      guest_session_hash: 'guestSessionHash' in owner ? owner.guestSessionHash : null,
      contact_name: 'Test Customer',
      contact_email: opts.email ?? 'customer@example.com',
      cinema_name: 'Cinema',
      room_name: 'Room',
      movie_title: 'Movie',
      start_at: fixture.order.startAt,
      total_amount: 80000 * seatCount,
      cancellation_tiers: JSON.stringify(fixture.order.cancellationTiers),
      idempotency_key: randomUUID(),
      request_hash: 'a'.repeat(64),
      created_at: at(created),
      ...times[kind],
    });
    const seatIds: string[] = [];
    for (let i = 0; i < seatCount; i++) {
      const seatId = randomUUID();
      const n = column++;
      await db('seats').insert({
        id: seatId,
        layout_id: layoutId,
        seat_type_code: 'COUPLE',
        row_label: 'C',
        column_number: n,
        x: n,
        y: 2,
      });
      await db('order_seats').insert({
        order_id: id,
        seat_id: seatId,
        showtime_id: fixture.order.showtimeId,
        layout_id: layoutId,
        seat_label: `C${n}`,
        seat_type_code: 'COUPLE',
        max_occupancy: 2,
        unit_amount: 80000,
        released_at: kind === 'paid' || kind === 'pending' ? null : at(created + 3 * MINUTE),
      });
      seatIds.push(seatId);
    }
    return { id, seatIds, bookingCode };
  }

  async function issueTickets(orderId: string, seatIds: string[]) {
    const rows = seatIds.map((seatId) => ({
      order_id: orderId,
      seat_id: seatId,
      ticket_code: fakeTicketCode(),
    }));
    await db('tickets').insert(rows);
    return rows.map((r) => r.ticket_code);
  }

  return { fixture, customer, placeOrder, issueTickets };
}

export type HistoryFixture = Awaited<ReturnType<typeof createHistoryFixture>>;
