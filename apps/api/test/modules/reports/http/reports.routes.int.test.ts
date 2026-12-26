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
