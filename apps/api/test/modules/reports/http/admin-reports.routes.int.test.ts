import { newBookingCode } from '@/modules/orders/services/order-identity';
import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { signInAs } from '@test/support/factories/sessions';
import { createTestApp } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

const { db } = useTestDb();
const ENDPOINT = '/api/v1/admin/reports/overview';
const GUEST_HASH = 'a'.repeat(64);
const TIERS = JSON.stringify([{ hours: 24, percent: 80 }]);
const BANK_ACCOUNT = {
  bank_bin: '970436',
  account_number: '0123456789',
  account_name: 'NGUYEN VAN AN',
};

function hex64() {
  return randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
}

let app: ReturnType<typeof createTestApp>;

beforeEach(() => {
  app = createTestApp({ db });
});

async function setupReportWorld() {
  const catalog = await createCatalogFixture(db);
  await db('seat_types').insert({
    code: 'STANDARD',
    name: 'Standard',
    width: 1,
    max_occupancy: 1,
  });

  // Room layout capacity for published screenings:
  // 2 active STANDARD (2 * 1) + 2 active COUPLE (2 * 2) = 6; 1 inactive STANDARD is excluded.
  const stdSeat1 = randomUUID();
  const stdSeat2 = randomUUID();
  const inactiveSeat = randomUUID();
  const coupleSeat1 = randomUUID();
  const coupleSeat2 = randomUUID();

  await db('seats').insert([
    {
      id: stdSeat1,
      layout_id: catalog.layoutId,
      seat_type_code: 'STANDARD',
      row_label: 'A',
      column_number: 1,
      x: 0,
      y: 0,
      status: 'active',
    },
    {
      id: stdSeat2,
      layout_id: catalog.layoutId,
      seat_type_code: 'STANDARD',
      row_label: 'A',
      column_number: 2,
      x: 1,
      y: 0,
      status: 'active',
    },
    {
      id: inactiveSeat,
      layout_id: catalog.layoutId,
      seat_type_code: 'STANDARD',
      row_label: 'A',
      column_number: 3,
      x: 2,
      y: 0,
      status: 'inactive',
    },
    {
      id: coupleSeat1,
      layout_id: catalog.layoutId,
      seat_type_code: 'COUPLE',
      row_label: 'B',
      column_number: 1,
      x: 0,
      y: 1,
      status: 'active',
    },
    {
      id: coupleSeat2,
      layout_id: catalog.layoutId,
      seat_type_code: 'COUPLE',
      row_label: 'B',
      column_number: 2,
      x: 2,
      y: 1,
      status: 'active',
    },
  ]);

  const popcornId = randomUUID();
  const colaId = randomUUID();
  await db('concessions').insert([
    { id: popcornId, type: 'food', code: 'POPCORN', name: 'Popcorn L', price: 50_000 },
    { id: colaId, type: 'drink', code: 'COLA', name: 'Cola M', price: 30_000 },
  ]);

  return {
    ...catalog,
    seats: { stdSeat1, stdSeat2, inactiveSeat, coupleSeat1, coupleSeat2 },
    concessions: { popcornId, colaId },
  };
}

async function insertScreening(params: {
  cinemaId: string;
  roomId: string;
  layoutId: string;
  movieId: string;
  versionId: string;
  startAtIso: string;
  status: 'draft' | 'published' | 'cancelled';
}) {
  const id = randomUUID();
  const startAt = new Date(params.startAtIso);
  const endAt = new Date(startAt.getTime() + 90 * 60_000);
  const blockedUntil = new Date(startAt.getTime() + 105 * 60_000);
  const salesOpenAt = new Date(startAt.getTime() - 3 * 86_400_000);

  await db('showtimes').insert({
    id,
    cinema_id: params.cinemaId,
    room_id: params.roomId,
    layout_id: params.layoutId,
    movie_id: params.movieId,
    movie_version_id: params.versionId,
    duration_minutes: 90,
    preroll_minutes: 0,
    start_at: startAt,
    end_at: endAt,
    blocked_until: blockedUntil,
    sales_close_at: startAt,
    status: params.status,
    sales_open_at: params.status === 'draft' ? null : salesOpenAt,
    published_at: params.status === 'draft' ? null : salesOpenAt,
    cancel_reason: params.status === 'cancelled' ? 'Projector maintenance' : null,
    cancelled_at: params.status === 'cancelled' ? new Date(startAt.getTime() - 3_600_000) : null,
  });

  return { id, startAt };
}

async function insertOrder(params: {
  showtimeId: string;
  cinemaId: string;
  layoutId: string;
  startAt: Date;
  bookedAtIso: string;
  kind: 'paid' | 'paid_cancelled' | 'unpaid_cancelled' | 'expired';
  seats: { seatId: string; label: string; type: 'STANDARD' | 'COUPLE'; unitAmount: number }[];
  concessions?: { concessionId: string; name: string; quantity: number; unitAmount: number }[];
  overrideTotal?: number;
}) {
  const id = randomUUID();
  const created = Date.parse(params.bookedAtIso);
  const seatTotal = params.seats.reduce((sum, s) => sum + s.unitAmount, 0);
  const concessionTotal = (params.concessions ?? []).reduce(
    (sum, c) => sum + c.quantity * c.unitAmount,
    0,
  );
  const totalAmount = params.overrideTotal ?? seatTotal + concessionTotal;

  const checkpoints =
    params.kind === 'paid'
      ? {
          status: 'paid',
          version: 3,
          confirmed_at: new Date(created + 60_000),
          paid_at: new Date(created + 120_000),
          payment_expires_at: new Date(created + 360_000),
          expires_at: new Date(created + 420_000),
          cancelled_at: null,
        }
      : params.kind === 'paid_cancelled'
        ? {
            status: 'cancelled',
            version: 4,
            confirmed_at: new Date(created + 60_000),
            paid_at: new Date(created + 120_000),
            payment_expires_at: new Date(created + 360_000),
            expires_at: new Date(created + 420_000),
            cancelled_at: new Date(created + 600_000),
          }
        : params.kind === 'unpaid_cancelled'
          ? {
              status: 'cancelled',
              version: 2,
              confirmed_at: null,
              paid_at: null,
              payment_expires_at: null,
              expires_at: new Date(created + 180_000),
              cancelled_at: new Date(created + 60_000),
            }
          : {
              status: 'expired',
              version: 3,
              confirmed_at: new Date(created + 60_000),
              paid_at: null,
              payment_expires_at: new Date(created + 360_000),
              expires_at: new Date(created + 420_000),
              cancelled_at: null,
            };

  await db('orders').insert({
    id,
    booking_code: newBookingCode(),
    showtime_id: params.showtimeId,
    cinema_id: params.cinemaId,
    user_id: null,
    guest_session_hash: GUEST_HASH,
    contact_name: 'Report Customer',
    contact_email: 'report@example.com',
    cinema_name: 'Cinema',
    room_name: 'Room',
    movie_title: 'Movie',
    start_at: params.startAt,
    total_amount: totalAmount,
    cancellation_tiers: TIERS,
    idempotency_key: randomUUID(),
    request_hash: hex64(),
    created_at: new Date(created),
    updated_at: new Date(created),
    ...checkpoints,
  });

  const releasedAt = params.kind === 'paid' ? null : new Date(created + 600_000);
  if (params.seats.length) {
    await db('order_seats').insert(
      params.seats.map((seat) => ({
        order_id: id,
        seat_id: seat.seatId,
        showtime_id: params.showtimeId,
        layout_id: params.layoutId,
        seat_label: seat.label,
        seat_type_code: seat.type,
        max_occupancy: seat.type === 'COUPLE' ? 2 : 1,
        unit_amount: seat.unitAmount,
        released_at: releasedAt,
      })),
    );
  }
  if (params.concessions?.length) {
    await db('order_concessions').insert(
      params.concessions.map((item) => ({
        order_id: id,
        concession_id: item.concessionId,
        concession_name: item.name,
        quantity: item.quantity,
        unit_amount: item.unitAmount,
      })),
    );
  }

  return { id, totalAmount };
}

async function insertLatePaymentRefund(orderId: string, cinemaId: string, amount: number) {
  const eventId = randomUUID();
  await db('payment_events').insert({
    event_id: eventId,
    payment_id: randomUUID(),
    order_id: orderId,
    fingerprint: hex64(),
    status: 'succeeded',
    amount,
    currency: 'VND',
    occurred_at: new Date('2026-12-18T10:00:00+07:00'),
    outcome: 'refund_pending',
    reason: 'late_payment',
  });
  await db('refunds').insert({
    order_id: orderId,
    cinema_id: cinemaId,
    source: 'late_payment',
    payment_event_id: eventId,
    status: 'awaiting_account',
    amount,
    percent: 100,
  });
}

describe('GET /admin/reports/overview', () => {
  it('matches hand-calculated totals across multi-line orders, couple seats, cancellations, late payments and midnight screenings', async () => {
    const world = await setupReportWorld();
    const admin = await signInAs(db, 'admin');

    // Previous period [2026-12-14..2026-12-17]: one screening on 2026-12-15 (capacity 6) with 1 paid standard seat (90,000).
    const prevShow = await insertScreening({
      ...world,
      startAtIso: '2026-12-15T19:00:00+07:00',
      status: 'published',
    });
    await insertOrder({
      showtimeId: prevShow.id,
      cinemaId: world.cinemaId,
      layoutId: world.layoutId,
      startAt: prevShow.startAt,
      bookedAtIso: '2026-12-14T10:00:00+07:00',
      kind: 'paid',
      seats: [{ seatId: world.seats.stdSeat1, label: 'A1', type: 'STANDARD', unitAmount: 90_000 }],
    });

    // Current period [2026-12-18..2026-12-21] (4 days):
    // 1) 2026-12-18: no screenings at all -> null in byDay.
    // 2) 2026-12-19 evening screening (booked earlier on 2026-12-17 -> still counted on 2026-12-19 show_date):
    //    - Paid order with 2 physical seats (1 STANDARD = 90k + 1 COUPLE = 150k -> 2 tickets, 3 seats, 240k)
    //      and 2 concession lines (2 * 50k + 3 * 30k = 190k) -> total 430k, ZERO fan-out duplication.
    //    - Duplicate late_payment refund (430k) attached -> ignored by revenue and cancelledOrders.
    const satEvening = await insertScreening({
      ...world,
      startAtIso: '2026-12-19T20:00:00+07:00',
      status: 'published',
    });
    const paidMultiOrder = await insertOrder({
      showtimeId: satEvening.id,
      cinemaId: world.cinemaId,
      layoutId: world.layoutId,
      startAt: satEvening.startAt,
      bookedAtIso: '2026-12-17T09:00:00+07:00',
      kind: 'paid',
      seats: [
        { seatId: world.seats.stdSeat1, label: 'A1', type: 'STANDARD', unitAmount: 90_000 },
        { seatId: world.seats.coupleSeat1, label: 'B1', type: 'COUPLE', unitAmount: 150_000 },
      ],
      concessions: [
        {
          concessionId: world.concessions.popcornId,
          name: 'Popcorn L',
          quantity: 2,
          unitAmount: 50_000,
        },
        {
          concessionId: world.concessions.colaId,
          name: 'Cola M',
          quantity: 3,
          unitAmount: 30_000,
        },
      ],
    });
    await insertLatePaymentRefund(paidMultiOrder.id, world.cinemaId, 430_000);

    // 3) 2026-12-20 00:30+07:00 (after midnight Sunday) -> belongs to Saturday 2026-12-19 show_date!
    //    - Paid-then-cancelled order of 230,000 VND with 80% cancellation refund (184,000) -> 46,000 retained.
    //    - Unpaid cancelled order and expired order with late_payment refund -> completely excluded.
    const afterMidnight = await insertScreening({
      ...world,
      startAtIso: '2026-12-20T00:30:00+07:00',
      status: 'published',
    });
    const cancelledPaidOrder = await insertOrder({
      showtimeId: afterMidnight.id,
      cinemaId: world.cinemaId,
      layoutId: world.layoutId,
      startAt: afterMidnight.startAt,
      bookedAtIso: '2026-12-18T11:00:00+07:00',
      kind: 'paid_cancelled',
      seats: [
        { seatId: world.seats.coupleSeat1, label: 'B1', type: 'COUPLE', unitAmount: 180_000 },
      ],
      concessions: [
        {
          concessionId: world.concessions.popcornId,
          name: 'Popcorn L',
          quantity: 1,
          unitAmount: 50_000,
        },
      ],
    });
    await db('refunds').insert({
      order_id: cancelledPaidOrder.id,
      cinema_id: world.cinemaId,
      source: 'cancellation',
      status: 'requested',
      amount: 184_000,
      percent: 80,
      ...BANK_ACCOUNT,
    });
    await insertOrder({
      showtimeId: afterMidnight.id,
      cinemaId: world.cinemaId,
      layoutId: world.layoutId,
      startAt: afterMidnight.startAt,
      bookedAtIso: '2026-12-18T12:00:00+07:00',
      kind: 'unpaid_cancelled',
      seats: [{ seatId: world.seats.stdSeat1, label: 'A1', type: 'STANDARD', unitAmount: 90_000 }],
    });
    const expiredOrder = await insertOrder({
      showtimeId: afterMidnight.id,
      cinemaId: world.cinemaId,
      layoutId: world.layoutId,
      startAt: afterMidnight.startAt,
      bookedAtIso: '2026-12-18T13:00:00+07:00',
      kind: 'expired',
      seats: [{ seatId: world.seats.stdSeat2, label: 'A2', type: 'STANDARD', unitAmount: 90_000 }],
    });
    await insertLatePaymentRefund(expiredOrder.id, world.cinemaId, 90_000);

    // Cancelled and draft screenings on 2026-12-19 and 2026-12-20 must NOT add capacity or mark 2026-12-20 active.
    await insertScreening({
      ...world,
      startAtIso: '2026-12-19T14:00:00+07:00',
      status: 'cancelled',
    });
    await insertScreening({
      ...world,
      startAtIso: '2026-12-19T10:00:00+07:00',
      status: 'draft',
    });
    await insertScreening({
      ...world,
      startAtIso: '2026-12-20T15:00:00+07:00',
      status: 'cancelled',
    });
    await insertScreening({
      ...world,
      startAtIso: '2026-12-20T18:00:00+07:00',
      status: 'draft',
    });

    // 4) 2026-12-21: published screening with zero orders -> 0s (not null).
    await insertScreening({
      ...world,
      startAtIso: '2026-12-21T18:00:00+07:00',
      status: 'published',
    });

    const res = await request(app)
      .get(ENDPOINT)
      .query({ from: '2026-12-18', to: '2026-12-21' })
      .set('authorization', admin.authorization)
      .expect(200);

    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual({
      summary: {
        revenue: 476_000,
        ticketRevenue: 240_000,
        concessionRevenue: 190_000,
        retainedRevenue: 46_000,
        ticketsSold: 2,
        seatsSold: 3,
        capacity: 18,
        occupancyRate: 0.1667,
        paidOrders: 1,
        cancelledOrders: 1,
      },
      previous: {
        from: '2026-12-14',
        to: '2026-12-17',
        summary: {
          revenue: 90_000,
          ticketRevenue: 90_000,
          concessionRevenue: 0,
          retainedRevenue: 0,
          ticketsSold: 1,
          seatsSold: 1,
          capacity: 6,
          occupancyRate: 0.1667,
          paidOrders: 1,
          cancelledOrders: 0,
        },
      },
      byDay: [
        {
          date: '2026-12-18',
          revenue: null,
          ticketsSold: null,
          capacity: null,
          occupancyRate: null,
        },
        {
          date: '2026-12-19',
          revenue: 476_000,
          ticketsSold: 2,
          capacity: 12,
          occupancyRate: 0.25,
        },
        {
          date: '2026-12-20',
          revenue: null,
          ticketsSold: null,
          capacity: null,
          occupancyRate: null,
        },
        {
          date: '2026-12-21',
          revenue: 0,
          ticketsSold: 0,
          capacity: 6,
          occupancyRate: 0,
        },
      ],
    });

    // Acceptance invariant: sum of active days in byDay equals summary.
    const activeDays = res.body.data.byDay.filter(
      (day: { revenue: number | null }) => day.revenue !== null,
    );
    expect(activeDays.reduce((sum: number, day: { revenue: number }) => sum + day.revenue, 0)).toBe(
      res.body.data.summary.revenue,
    );
    expect(
      activeDays.reduce((sum: number, day: { ticketsSold: number }) => sum + day.ticketsSold, 0),
    ).toBe(res.body.data.summary.ticketsSold);
    expect(
      activeDays.reduce((sum: number, day: { capacity: number }) => sum + day.capacity, 0),
    ).toBe(res.body.data.summary.capacity);
  });

  it('clamps occupancyRate to 1 when seats are deactivated after sale and returns null when capacity becomes 0', async () => {
    const world = await setupReportWorld();
    const admin = await signInAs(db, 'admin');

    const show = await insertScreening({
      ...world,
      startAtIso: '2026-12-19T19:00:00+07:00',
      status: 'published',
    });
    // Sell two couple seats (seatsSold = 4).
    await insertOrder({
      showtimeId: show.id,
      cinemaId: world.cinemaId,
      layoutId: world.layoutId,
      startAt: show.startAt,
      bookedAtIso: '2026-12-18T10:00:00+07:00',
      kind: 'paid',
      seats: [
        { seatId: world.seats.coupleSeat1, label: 'B1', type: 'COUPLE', unitAmount: 150_000 },
        { seatId: world.seats.coupleSeat2, label: 'B2', type: 'COUPLE', unitAmount: 150_000 },
      ],
    });

    // Deactivate both couple seats so active capacity drops from 6 to 2 (seatsSold = 4 > capacity = 2).
    await db('seats')
      .whereIn('id', [world.seats.coupleSeat1, world.seats.coupleSeat2])
      .update({ status: 'inactive' });

    const clamped = await request(app)
      .get(ENDPOINT)
      .query({ from: '2026-12-19', to: '2026-12-19' })
      .set('authorization', admin.authorization)
      .expect(200);
    expect(clamped.body.data.summary).toMatchObject({
      ticketsSold: 2,
      seatsSold: 4,
      capacity: 2,
      occupancyRate: 1,
    });
    expect(clamped.body.data.byDay[0]).toMatchObject({ capacity: 2, occupancyRate: 1 });

    // Deactivate remaining seats so capacity = 0 -> occupancyRate is null.
    await db('seats').where({ layout_id: world.layoutId }).update({ status: 'inactive' });
    const zeroCap = await request(app)
      .get(ENDPOINT)
      .query({ from: '2026-12-19', to: '2026-12-19' })
      .set('authorization', admin.authorization)
      .expect(200);
    expect(zeroCap.body.data.summary).toMatchObject({ capacity: 0, occupancyRate: null });
    expect(zeroCap.body.data.byDay[0]).toMatchObject({ capacity: 0, occupancyRate: null });
  });

  it('enforces cinema scope for managers, movieId filters, and RBAC', async () => {
    const worldA = await setupReportWorld();
    const showA = await insertScreening({
      ...worldA,
      startAtIso: '2026-12-19T18:00:00+07:00',
      status: 'published',
    });
    await insertOrder({
      showtimeId: showA.id,
      cinemaId: worldA.cinemaId,
      layoutId: worldA.layoutId,
      startAt: showA.startAt,
      bookedAtIso: '2026-12-18T10:00:00+07:00',
      kind: 'paid',
      seats: [{ seatId: worldA.seats.stdSeat1, label: 'A1', type: 'STANDARD', unitAmount: 90_000 }],
    });

    // Second cinema & second movie
    const cinemaB = makeCinemaRow();
    const roomB = randomUUID();
    const layoutB = randomUUID();
    const seatB = randomUUID();
    const movie2 = randomUUID();
    const version2 = randomUUID();
    await db('cinemas').insert(cinemaB);
    await db('rooms').insert({ id: roomB, cinema_id: cinemaB.id, name: 'Room B', code: 'B' });
    await db('room_layouts').insert({
      id: layoutB,
      room_id: roomB,
      version: 1,
      status: 'published',
      published_at: db.fn.now(),
      grid_rows: 4,
      grid_cols: 4,
    });
    await db('seats').insert({
      id: seatB,
      layout_id: layoutB,
      seat_type_code: 'STANDARD',
      row_label: 'A',
      column_number: 1,
      x: 0,
      y: 0,
      status: 'active',
    });
    await db('movies').insert({ id: movie2, title: 'Second Movie', slug: 'second-movie' });
    await db('movie_versions').insert({
      id: version2,
      movie_id: movie2,
      dimension: '2D',
      experience: 'STANDARD',
      audio_language_code: 'vi',
    });
    const showB = await insertScreening({
      cinemaId: cinemaB.id,
      roomId: roomB,
      layoutId: layoutB,
      movieId: movie2,
      versionId: version2,
      startAtIso: '2026-12-19T18:00:00+07:00',
      status: 'published',
    });
    await insertOrder({
      showtimeId: showB.id,
      cinemaId: cinemaB.id,
      layoutId: layoutB,
      startAt: showB.startAt,
      bookedAtIso: '2026-12-18T10:00:00+07:00',
      kind: 'paid',
      seats: [{ seatId: seatB, label: 'A1', type: 'STANDARD', unitAmount: 110_000 }],
    });

    const managerA = await signInAs(db, 'manager', worldA.cinemaId);
    const admin = await signInAs(db, 'admin');
    const staff = await signInAs(db, 'staff', worldA.cinemaId);
    const customer = await signInAs(db, 'customer');

    // Manager omits cinemaId -> locked to cinema A (90,000, capacity 6)
    const managerOwn = await request(app)
      .get(ENDPOINT)
      .query({ from: '2026-12-19', to: '2026-12-19' })
      .set('authorization', managerA.authorization)
      .expect(200);
    expect(managerOwn.body.data.summary).toMatchObject({ revenue: 90_000, capacity: 6 });

    // Manager sends own cinemaId -> 200
    await request(app)
      .get(ENDPOINT)
      .query({ from: '2026-12-19', to: '2026-12-19', cinemaId: worldA.cinemaId })
      .set('authorization', managerA.authorization)
      .expect(200);

    // Manager sends another cinemaId -> 404 NOT_FOUND (same as unknown cinemaId)
    const outOfScope = await request(app)
      .get(ENDPOINT)
      .query({ from: '2026-12-19', to: '2026-12-19', cinemaId: cinemaB.id })
      .set('authorization', managerA.authorization)
      .expect(404);
    expect(outOfScope.body.code).toBe('NOT_FOUND');

    // Admin sees chain-wide total (90,000 + 110,000 = 200,000; capacity 6 + 1 = 7)
    const adminAll = await request(app)
      .get(ENDPOINT)
      .query({ from: '2026-12-19', to: '2026-12-19' })
      .set('authorization', admin.authorization)
      .expect(200);
    expect(adminAll.body.data.summary).toMatchObject({ revenue: 200_000, capacity: 7 });

    // Admin filters by movieId -> isolates movie2 (110,000, capacity 1)
    const adminByMovie = await request(app)
      .get(ENDPOINT)
      .query({ from: '2026-12-19', to: '2026-12-19', movieId: movie2 })
      .set('authorization', admin.authorization)
      .expect(200);
    expect(adminByMovie.body.data.summary).toMatchObject({ revenue: 110_000, capacity: 1 });

    // Admin filters by unknown cinemaId -> 404 NOT_FOUND
    await request(app)
      .get(ENDPOINT)
      .query({ from: '2026-12-19', to: '2026-12-19', cinemaId: randomUUID() })
      .set('authorization', admin.authorization)
      .expect(404);

    // Staff & customer -> 403; unauthenticated -> 401
    await request(app).get(ENDPOINT).set('authorization', staff.authorization).expect(403);
    await request(app).get(ENDPOINT).set('authorization', customer.authorization).expect(403);
    await request(app).get(ENDPOINT).expect(401);
  });

  it('validates 31 vs 32 days, reversed dates, half ranges and default 7-day window', async () => {
    await setupReportWorld();
    const admin = await signInAs(db, 'admin');

    const defaultWindow = await request(app)
      .get(ENDPOINT)
      .set('authorization', admin.authorization)
      .expect(200);
    expect(defaultWindow.body.data.byDay).toHaveLength(7);

    const maxWindow = await request(app)
      .get(ENDPOINT)
      .query({ from: '2026-12-01', to: '2026-12-31' })
      .set('authorization', admin.authorization)
      .expect(200);
    expect(maxWindow.body.data.byDay).toHaveLength(31);
    expect(maxWindow.body.data.previous).toEqual({
      from: '2026-10-31',
      to: '2026-11-30',
      summary: null,
    });

    for (const invalidQuery of [
      { from: '2026-12-01', to: '2027-01-01' },
      { from: '2026-12-15', to: '2026-12-14' },
      { from: '2026-12-01' },
      { to: '2026-12-07' },
    ]) {
      const res = await request(app)
        .get(ENDPOINT)
        .query(invalidQuery)
        .set('authorization', admin.authorization)
        .expect(400);
      expect(res.body.code).toBe('VALIDATION');
    }
  });
});

describe('GET /admin/reports/{cinemas,movies,time-slots,concessions}', () => {
  async function addExtraCinemaWithSeat(name: string, slug: string) {
    const cinema = { ...makeCinemaRow(), name, slug };
    const roomId = randomUUID();
    const layoutId = randomUUID();
    const seatId = randomUUID();
    await db('cinemas').insert(cinema);
    await db('rooms').insert({ id: roomId, cinema_id: cinema.id, name: 'Room 1', code: 'R1' });
    await db('room_layouts').insert({
      id: layoutId,
      room_id: roomId,
      version: 1,
      status: 'published',
      published_at: db.fn.now(),
      grid_rows: 4,
      grid_cols: 4,
    });
    await db('seats').insert({
      id: seatId,
      layout_id: layoutId,
      seat_type_code: 'STANDARD',
      row_label: 'A',
      column_number: 1,
      x: 0,
      y: 0,
      status: 'active',
    });
    return { cinemaId: cinema.id, cinemaName: cinema.name, roomId, layoutId, seatId };
  }

  async function addMovieWithVersion(title: string, slug: string, posterUrl: string | null = null) {
    const movieId = randomUUID();
    const versionId = randomUUID();
    await db('movies').insert({ id: movieId, title, slug, poster_url: posterUrl });
    await db('movie_versions').insert({
      id: versionId,
      movie_id: movieId,
      dimension: '2D',
      experience: 'STANDARD',
      audio_language_code: 'vi',
    });
    return { movieId, versionId };
  }

  it('compares cinemas for admin (403 for manager), includes zero-sale cinemas, and reconciles totals with overview', async () => {
    const worldA = await setupReportWorld();
    await db('cinemas').where({ id: worldA.cinemaId }).update({ name: 'Cinema Alpha' });
    const cinemaBeta = await addExtraCinemaWithSeat('Cinema Beta', 'cinema-beta');
    const cinemaZeroA = await addExtraCinemaWithSeat('Cinema Zero A', 'cinema-zero-a');
    const cinemaZeroB = await addExtraCinemaWithSeat('Cinema Zero B', 'cinema-zero-b');
    // Cinema with no screenings at all must not appear.
    await addExtraCinemaWithSeat('Cinema Idle', 'cinema-idle');

    // Cinema Alpha: 1 paid order (240k tickets + 100k popcorn = 340k) + 1 paid_cancelled order (200k - 160k refund = 40k retained) -> 380k
    const showAlpha1 = await insertScreening({
      ...worldA,
      startAtIso: '2026-12-19T18:00:00+07:00',
      status: 'published',
    });
    await insertOrder({
      showtimeId: showAlpha1.id,
      cinemaId: worldA.cinemaId,
      layoutId: worldA.layoutId,
      startAt: showAlpha1.startAt,
      bookedAtIso: '2026-12-18T09:00:00+07:00',
      kind: 'paid',
      seats: [
        { seatId: worldA.seats.stdSeat1, label: 'A1', type: 'STANDARD', unitAmount: 90_000 },
        { seatId: worldA.seats.coupleSeat1, label: 'B1', type: 'COUPLE', unitAmount: 150_000 },
      ],
      concessions: [
        {
          concessionId: worldA.concessions.popcornId,
          name: 'Popcorn L',
          quantity: 2,
          unitAmount: 50_000,
        },
      ],
    });
    const cancelledOrder = await insertOrder({
      showtimeId: showAlpha1.id,
      cinemaId: worldA.cinemaId,
      layoutId: worldA.layoutId,
      startAt: showAlpha1.startAt,
      bookedAtIso: '2026-12-18T10:00:00+07:00',
      kind: 'paid_cancelled',
      seats: [
        { seatId: worldA.seats.stdSeat2, label: 'A2', type: 'STANDARD', unitAmount: 150_000 },
      ],
      concessions: [
        {
          concessionId: worldA.concessions.colaId,
          name: 'Cola M',
          quantity: 1,
          unitAmount: 50_000,
        },
      ],
    });
    await db('refunds').insert({
      order_id: cancelledOrder.id,
      cinema_id: worldA.cinemaId,
      source: 'cancellation',
      status: 'requested',
      amount: 160_000,
      percent: 80,
      ...BANK_ACCOUNT,
    });

    // Cinema Beta: 1 published screening (capacity 1), 1 paid ticket (110k)
    const showBeta = await insertScreening({
      cinemaId: cinemaBeta.cinemaId,
      roomId: cinemaBeta.roomId,
      layoutId: cinemaBeta.layoutId,
      movieId: worldA.movieId,
      versionId: worldA.versionId,
      startAtIso: '2026-12-19T19:00:00+07:00',
      status: 'published',
    });
    await insertOrder({
      showtimeId: showBeta.id,
      cinemaId: cinemaBeta.cinemaId,
      layoutId: cinemaBeta.layoutId,
      startAt: showBeta.startAt,
      bookedAtIso: '2026-12-18T11:00:00+07:00',
      kind: 'paid',
      seats: [{ seatId: cinemaBeta.seatId, label: 'A1', type: 'STANDARD', unitAmount: 110_000 }],
    });

    // Two cinemas with published screenings and zero tickets sold -> both appear with 0s, sorted by name ASC
    await insertScreening({
      cinemaId: cinemaZeroB.cinemaId,
      roomId: cinemaZeroB.roomId,
      layoutId: cinemaZeroB.layoutId,
      movieId: worldA.movieId,
      versionId: worldA.versionId,
      startAtIso: '2026-12-19T15:00:00+07:00',
      status: 'published',
    });
    await insertScreening({
      cinemaId: cinemaZeroA.cinemaId,
      roomId: cinemaZeroA.roomId,
      layoutId: cinemaZeroA.layoutId,
      movieId: worldA.movieId,
      versionId: worldA.versionId,
      startAtIso: '2026-12-19T15:00:00+07:00',
      status: 'published',
    });

    const admin = await signInAs(db, 'admin');
    const manager = await signInAs(db, 'manager', worldA.cinemaId);
    const staff = await signInAs(db, 'staff', worldA.cinemaId);

    // Manager & staff -> 403 FORBIDDEN; unauthenticated -> 401
    const managerRes = await request(app)
      .get('/api/v1/admin/reports/cinemas')
      .query({ from: '2026-12-19', to: '2026-12-19' })
      .set('authorization', manager.authorization)
      .expect(403);
    expect(managerRes.body.code).toBe('FORBIDDEN');

    await request(app)
      .get('/api/v1/admin/reports/cinemas')
      .set('authorization', staff.authorization)
      .expect(403);
    await request(app).get('/api/v1/admin/reports/cinemas').expect(401);

    const [cinemasRes, overviewRes] = await Promise.all([
      request(app)
        .get('/api/v1/admin/reports/cinemas')
        .query({ from: '2026-12-19', to: '2026-12-19' })
        .set('authorization', admin.authorization)
        .expect(200),
      request(app)
        .get('/api/v1/admin/reports/overview')
        .query({ from: '2026-12-19', to: '2026-12-19' })
        .set('authorization', admin.authorization)
        .expect(200),
    ]);

    expect(cinemasRes.headers['cache-control']).toBe('no-store');
    expect(cinemasRes.body.data).toEqual([
      {
        cinemaId: worldA.cinemaId,
        cinemaName: 'Cinema Alpha',
        showtimeCount: 1,
        revenue: 380_000,
        ticketsSold: 2,
        occupancyRate: 0.5,
      },
      {
        cinemaId: cinemaBeta.cinemaId,
        cinemaName: 'Cinema Beta',
        showtimeCount: 1,
        revenue: 110_000,
        ticketsSold: 1,
        occupancyRate: 1,
      },
      {
        cinemaId: cinemaZeroA.cinemaId,
        cinemaName: 'Cinema Zero A',
        showtimeCount: 1,
        revenue: 0,
        ticketsSold: 0,
        occupancyRate: 0,
      },
      {
        cinemaId: cinemaZeroB.cinemaId,
        cinemaName: 'Cinema Zero B',
        showtimeCount: 1,
        revenue: 0,
        ticketsSold: 0,
        occupancyRate: 0,
      },
    ]);

    const totalRevenue = cinemasRes.body.data.reduce(
      (sum: number, item: { revenue: number }) => sum + item.revenue,
      0,
    );
    const totalTickets = cinemasRes.body.data.reduce(
      (sum: number, item: { ticketsSold: number }) => sum + item.ticketsSold,
      0,
    );
    expect(totalRevenue).toBe(overviewRes.body.data.summary.revenue);
    expect(totalTickets).toBe(overviewRes.body.data.summary.ticketsSold);
  });

  it('sorts and paginates movies with deterministic tie-breakers, includes zero-sale movies, and matches overview', async () => {
    const world = await setupReportWorld();
    await db('movies')
      .where({ id: world.movieId })
      .update({ title: 'Movie Bravo', poster_url: 'https://image.example/bravo.jpg' });
    const movieAlpha = await addMovieWithVersion(
      'Movie Alpha',
      'movie-alpha',
      'https://image.example/alpha.jpg',
    );
    const movieCharlie = await addMovieWithVersion('Movie Charlie', 'movie-charlie', null);
    // Unscheduled movie must not appear.
    await addMovieWithVersion('Movie Unscheduled', 'movie-unscheduled', null);

    // Movie Bravo: 1 screening (cap 6), 1 couple seat @ 200k -> revenue 200k, ticketsSold 1, seatsSold 2 (occupancy 0.3333)
    const showBravo = await insertScreening({
      ...world,
      startAtIso: '2026-12-19T12:00:00+07:00',
      status: 'published',
    });
    await insertOrder({
      showtimeId: showBravo.id,
      cinemaId: world.cinemaId,
      layoutId: world.layoutId,
      startAt: showBravo.startAt,
      bookedAtIso: '2026-12-18T09:00:00+07:00',
      kind: 'paid',
      seats: [
        { seatId: world.seats.coupleSeat1, label: 'B1', type: 'COUPLE', unitAmount: 200_000 },
      ],
    });

    // Movie Alpha: 2 screenings (cap 12), 2 standard seats @ 100k -> revenue 200k (tied with Bravo!), ticketsSold 2, seatsSold 2 (occupancy 0.1667)
    const showAlpha1 = await insertScreening({
      ...world,
      movieId: movieAlpha.movieId,
      versionId: movieAlpha.versionId,
      startAtIso: '2026-12-19T15:00:00+07:00',
      status: 'published',
    });
    await insertScreening({
      ...world,
      movieId: movieAlpha.movieId,
      versionId: movieAlpha.versionId,
      startAtIso: '2026-12-19T18:00:00+07:00',
      status: 'published',
    });
    await insertOrder({
      showtimeId: showAlpha1.id,
      cinemaId: world.cinemaId,
      layoutId: world.layoutId,
      startAt: showAlpha1.startAt,
      bookedAtIso: '2026-12-18T10:00:00+07:00',
      kind: 'paid',
      seats: [
        { seatId: world.seats.stdSeat1, label: 'A1', type: 'STANDARD', unitAmount: 100_000 },
        { seatId: world.seats.stdSeat2, label: 'A2', type: 'STANDARD', unitAmount: 100_000 },
      ],
    });

    // Movie Charlie: 1 screening (cap 6), zero sales -> revenue 0, ticketsSold 0, occupancyRate 0
    await insertScreening({
      ...world,
      movieId: movieCharlie.movieId,
      versionId: movieCharlie.versionId,
      startAtIso: '2026-12-19T21:00:00+07:00',
      status: 'published',
    });

    const admin = await signInAs(db, 'admin');

    // Default sort (revenue DESC) -> Alpha and Bravo tied at 200k, Alpha wins tie-breaker by title; page 1 limit 2
    const page1 = await request(app)
      .get('/api/v1/admin/reports/movies')
      .query({ from: '2026-12-19', to: '2026-12-19', page: 1, limit: 2 })
      .set('authorization', admin.authorization)
      .expect(200);
    expect(page1.body.meta).toEqual({
      total: 3,
      page: 1,
      limit: 2,
      totalPages: 2,
      hasNextPage: true,
      hasPreviousPage: false,
    });
    expect(page1.body.data).toEqual([
      {
        movieId: movieAlpha.movieId,
        movieTitle: 'Movie Alpha',
        posterUrl: 'https://image.example/alpha.jpg',
        showtimeCount: 2,
        revenue: 200_000,
        ticketsSold: 2,
        occupancyRate: 0.1667,
      },
      {
        movieId: world.movieId,
        movieTitle: 'Movie Bravo',
        posterUrl: 'https://image.example/bravo.jpg',
        showtimeCount: 1,
        revenue: 200_000,
        ticketsSold: 1,
        occupancyRate: 0.3333,
      },
    ]);

    // Page 2 -> Movie Charlie with 0 values
    const page2 = await request(app)
      .get('/api/v1/admin/reports/movies')
      .query({ from: '2026-12-19', to: '2026-12-19', page: 2, limit: 2 })
      .set('authorization', admin.authorization)
      .expect(200);
    expect(page2.body.meta).toMatchObject({
      total: 3,
      page: 2,
      limit: 2,
      hasNextPage: false,
      hasPreviousPage: true,
    });
    expect(page2.body.data).toEqual([
      {
        movieId: movieCharlie.movieId,
        movieTitle: 'Movie Charlie',
        posterUrl: null,
        showtimeCount: 1,
        revenue: 0,
        ticketsSold: 0,
        occupancyRate: 0,
      },
    ]);

    // Sort by occupancyRate -> Bravo (0.3333), Alpha (0.1667), Charlie (0)
    const byOccupancy = await request(app)
      .get('/api/v1/admin/reports/movies')
      .query({ from: '2026-12-19', to: '2026-12-19', sort: 'occupancyRate' })
      .set('authorization', admin.authorization)
      .expect(200);
    expect(byOccupancy.body.data.map((m: { movieTitle: string }) => m.movieTitle)).toEqual([
      'Movie Bravo',
      'Movie Alpha',
      'Movie Charlie',
    ]);

    // Sort by ticketsSold -> Alpha (2), Bravo (1), Charlie (0)
    const byTickets = await request(app)
      .get('/api/v1/admin/reports/movies')
      .query({ from: '2026-12-19', to: '2026-12-19', sort: 'ticketsSold' })
      .set('authorization', admin.authorization)
      .expect(200);
    expect(byTickets.body.data.map((m: { movieTitle: string }) => m.movieTitle)).toEqual([
      'Movie Alpha',
      'Movie Bravo',
      'Movie Charlie',
    ]);

    // Reconcile all movies against overview
    const overview = await request(app)
      .get('/api/v1/admin/reports/overview')
      .query({ from: '2026-12-19', to: '2026-12-19' })
      .set('authorization', admin.authorization)
      .expect(200);
    expect(
      byTickets.body.data.reduce((sum: number, m: { revenue: number }) => sum + m.revenue, 0),
    ).toBe(overview.body.data.summary.revenue);
    expect(
      byTickets.body.data.reduce(
        (sum: number, m: { ticketsSold: number }) => sum + m.ticketsSold,
        0,
      ),
    ).toBe(overview.body.data.summary.ticketsSold);
  });

  it('buckets exact 05:00, 12:00, 17:00, 21:00 and post-midnight screenings into the right weekday and time-slot cells', async () => {
    const world = await setupReportWorld();
    const admin = await signInAs(db, 'admin');

    // Business date 2026-12-19 is Saturday (ISO weekday = 6):
    const s0500 = await insertScreening({
      ...world,
      startAtIso: '2026-12-19T05:00:00+07:00',
      status: 'published',
    });
    const s1200 = await insertScreening({
      ...world,
      startAtIso: '2026-12-19T12:00:00+07:00',
      status: 'published',
    });
    const s1700 = await insertScreening({
      ...world,
      startAtIso: '2026-12-19T17:00:00+07:00',
      status: 'published',
    });
    const s2100 = await insertScreening({
      ...world,
      startAtIso: '2026-12-19T21:00:00+07:00',
      status: 'published',
    });
    // 00:30 Sunday morning still belongs to Saturday business date (weekday 6) and night slot!
    const s0030 = await insertScreening({
      ...world,
      startAtIso: '2026-12-20T00:30:00+07:00',
      status: 'published',
    });
    // Cancelled screening on Monday morning must NOT produce a Monday cell.
    await insertScreening({
      ...world,
      startAtIso: '2026-12-21T08:00:00+07:00',
      status: 'cancelled',
    });

    await insertOrder({
      showtimeId: s0500.id,
      cinemaId: world.cinemaId,
      layoutId: world.layoutId,
      startAt: s0500.startAt,
      bookedAtIso: '2026-12-18T08:00:00+07:00',
      kind: 'paid',
      seats: [{ seatId: world.seats.stdSeat1, label: 'A1', type: 'STANDARD', unitAmount: 90_000 }],
    });
    await insertOrder({
      showtimeId: s1200.id,
      cinemaId: world.cinemaId,
      layoutId: world.layoutId,
      startAt: s1200.startAt,
      bookedAtIso: '2026-12-18T09:00:00+07:00',
      kind: 'paid',
      seats: [
        { seatId: world.seats.coupleSeat1, label: 'B1', type: 'COUPLE', unitAmount: 150_000 },
      ],
    });
    await insertOrder({
      showtimeId: s2100.id,
      cinemaId: world.cinemaId,
      layoutId: world.layoutId,
      startAt: s2100.startAt,
      bookedAtIso: '2026-12-18T10:00:00+07:00',
      kind: 'paid',
      seats: [{ seatId: world.seats.stdSeat1, label: 'A1', type: 'STANDARD', unitAmount: 90_000 }],
    });
    await insertOrder({
      showtimeId: s0030.id,
      cinemaId: world.cinemaId,
      layoutId: world.layoutId,
      startAt: s0030.startAt,
      bookedAtIso: '2026-12-18T11:00:00+07:00',
      kind: 'paid',
      seats: [
        { seatId: world.seats.coupleSeat1, label: 'B1', type: 'COUPLE', unitAmount: 150_000 },
      ],
    });
    // s1700 has zero sales -> still returned with ticketsSold: 0, occupancyRate: 0.
    expect(s1700.id).toBeDefined();

    const [slotsRes, overviewRes] = await Promise.all([
      request(app)
        .get('/api/v1/admin/reports/time-slots')
        .query({ from: '2026-12-19', to: '2026-12-21' })
        .set('authorization', admin.authorization)
        .expect(200),
      request(app)
        .get('/api/v1/admin/reports/overview')
        .query({ from: '2026-12-19', to: '2026-12-21' })
        .set('authorization', admin.authorization)
        .expect(200),
    ]);

    expect(slotsRes.body.data).toEqual([
      {
        weekday: 6,
        slot: 'morning',
        showtimeCount: 1,
        ticketsSold: 1,
        occupancyRate: 0.1667,
      },
      {
        weekday: 6,
        slot: 'afternoon',
        showtimeCount: 1,
        ticketsSold: 1,
        occupancyRate: 0.3333,
      },
      {
        weekday: 6,
        slot: 'evening',
        showtimeCount: 1,
        ticketsSold: 0,
        occupancyRate: 0,
      },
      {
        weekday: 6,
        slot: 'night',
        showtimeCount: 2,
        ticketsSold: 2,
        occupancyRate: 0.25,
      },
    ]);

    const totalSlotTickets = slotsRes.body.data.reduce(
      (sum: number, s: { ticketsSold: number }) => sum + s.ticketsSold,
      0,
    );
    expect(totalSlotTickets).toBe(overviewRes.body.data.summary.ticketsSold);
  });

  it('excludes concession items from cancelled or expired orders, respects limit, and reconciles with overview concessionRevenue', async () => {
    const world = await setupReportWorld();
    const nachosId = randomUUID();
    await db('concessions').insert({
      id: nachosId,
      type: 'food',
      code: 'NACHOS',
      name: 'Nachos Cheese',
      price: 65_000,
    });

    const show = await insertScreening({
      ...world,
      startAtIso: '2026-12-19T19:00:00+07:00',
      status: 'published',
    });

    // Paid order: 2 Popcorn L (100k) + 2 Cola M (60k) -> tied on quantity = 2 ("Cola M" comes before "Popcorn L")
    await insertOrder({
      showtimeId: show.id,
      cinemaId: world.cinemaId,
      layoutId: world.layoutId,
      startAt: show.startAt,
      bookedAtIso: '2026-12-18T09:00:00+07:00',
      kind: 'paid',
      seats: [{ seatId: world.seats.stdSeat1, label: 'A1', type: 'STANDARD', unitAmount: 90_000 }],
      concessions: [
        {
          concessionId: world.concessions.popcornId,
          name: 'Popcorn L',
          quantity: 2,
          unitAmount: 50_000,
        },
        {
          concessionId: world.concessions.colaId,
          name: 'Cola M',
          quantity: 2,
          unitAmount: 30_000,
        },
      ],
    });

    // Paid-then-cancelled order containing Nachos Cheese (qty 5) + Popcorn L (qty 4) -> MUST NOT be counted!
    const cancelledOrder = await insertOrder({
      showtimeId: show.id,
      cinemaId: world.cinemaId,
      layoutId: world.layoutId,
      startAt: show.startAt,
      bookedAtIso: '2026-12-18T10:00:00+07:00',
      kind: 'paid_cancelled',
      seats: [{ seatId: world.seats.stdSeat2, label: 'A2', type: 'STANDARD', unitAmount: 90_000 }],
      concessions: [
        {
          concessionId: nachosId,
          name: 'Nachos Cheese',
          quantity: 5,
          unitAmount: 65_000,
        },
        {
          concessionId: world.concessions.popcornId,
          name: 'Popcorn L',
          quantity: 4,
          unitAmount: 50_000,
        },
      ],
    });
    await db('refunds').insert({
      order_id: cancelledOrder.id,
      cinema_id: world.cinemaId,
      source: 'cancellation',
      status: 'requested',
      amount: 492_000,
      percent: 80,
      ...BANK_ACCOUNT,
    });

    // Unpaid cancelled order with Nachos -> also excluded
    await insertOrder({
      showtimeId: show.id,
      cinemaId: world.cinemaId,
      layoutId: world.layoutId,
      startAt: show.startAt,
      bookedAtIso: '2026-12-18T11:00:00+07:00',
      kind: 'unpaid_cancelled',
      seats: [
        { seatId: world.seats.coupleSeat1, label: 'B1', type: 'COUPLE', unitAmount: 150_000 },
      ],
      concessions: [
        {
          concessionId: nachosId,
          name: 'Nachos Cheese',
          quantity: 3,
          unitAmount: 65_000,
        },
      ],
    });

    const manager = await signInAs(db, 'manager', world.cinemaId);

    const [concessionsRes, overviewRes] = await Promise.all([
      request(app)
        .get('/api/v1/admin/reports/concessions')
        .query({ from: '2026-12-19', to: '2026-12-19' })
        .set('authorization', manager.authorization)
        .expect(200),
      request(app)
        .get('/api/v1/admin/reports/overview')
        .query({ from: '2026-12-19', to: '2026-12-19' })
        .set('authorization', manager.authorization)
        .expect(200),
    ]);

    expect(concessionsRes.body.data).toEqual([
      {
        concessionId: world.concessions.colaId,
        name: 'Cola M',
        quantity: 2,
        revenue: 60_000,
      },
      {
        concessionId: world.concessions.popcornId,
        name: 'Popcorn L',
        quantity: 2,
        revenue: 100_000,
      },
    ]);

    const totalConcessionRevenue = concessionsRes.body.data.reduce(
      (sum: number, item: { revenue: number }) => sum + item.revenue,
      0,
    );
    expect(totalConcessionRevenue).toBe(overviewRes.body.data.summary.concessionRevenue);

    // Limit parameter & validation (max 50)
    const top1 = await request(app)
      .get('/api/v1/admin/reports/concessions')
      .query({ from: '2026-12-19', to: '2026-12-19', limit: 1 })
      .set('authorization', manager.authorization)
      .expect(200);
    expect(top1.body.data).toHaveLength(1);
    expect(top1.body.data[0].name).toBe('Cola M');

    const tooMany = await request(app)
      .get('/api/v1/admin/reports/concessions')
      .query({ limit: 51 })
      .set('authorization', manager.authorization)
      .expect(400);
    expect(tooMany.body.code).toBe('VALIDATION');
  });
});
