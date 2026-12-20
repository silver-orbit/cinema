import { OrdersRepository } from '@/modules/orders/model/orders.repository';
import { priceBill } from '@/modules/orders/services/bill.policy';
import type { CatalogShowtimesController } from '@/modules/showtimes/http/catalog-showtimes.controller';
import { catalogShowtimesRoutes } from '@/modules/showtimes/http/catalog-showtimes.routes';
import { useTestDb } from '@test/support/database';
import { createOrderFixture } from '@test/support/factories/orders';
import { createScreeningSeatGridFixture, insertOrderForSeat } from '@test/support/factories/seats';
import { createTestApp } from '@test/support/helpers';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

const { db } = useTestDb();
const app = createTestApp({ db });

describe('Catalog screening seats', () => {
  it('exposes inventory to guests', () => {
    const group = catalogShowtimesRoutes({} as CatalogShowtimesController);
    expect(
      group.routes.find((route) => route.operationId === 'getCatalogShowtimeSeats'),
    ).toMatchObject({
      method: 'get',
      path: '/:id/seats',
      access: { mode: 'public' },
      errors: [404],
    });
  });
  it('GET /catalog/showtimes/:id/seats reads retired layout of screening, handles couple/triple/inactive, expired holds, paymentExpiresAt, and paid after expiry', async () => {
    const fixture = await createScreeningSeatGridFixture(db);
    const now = Date.now();

    // singleSeatId has an expired pending order (uncleaned by worker): must NOT block seat map.
    await insertOrderForSeat(
      db,
      fixture.showtimeId,
      fixture.retiredLayoutId,
      fixture.seats.singleSeatId,
      {
        status: 'pending',
        createdAt: new Date(now - 300_000),
        expiresAt: new Date(now - 1_000),
      },
    );

    // coupleSeatId has pending_payment whose paymentExpiresAt passed, but expiresAt is still future: still held.
    await insertOrderForSeat(
      db,
      fixture.showtimeId,
      fixture.retiredLayoutId,
      fixture.seats.coupleSeatId,
      {
        status: 'pending_payment',
        createdAt: new Date(now - 300_000),
        confirmedAt: new Date(now - 240_000),
        paymentExpiresAt: new Date(now - 30_000),
        expiresAt: new Date(now + 120_000),
      },
    );

    // tripleSeatId has a paid order whose expiresAt is in the past: still sold.
    await insertOrderForSeat(
      db,
      fixture.showtimeId,
      fixture.retiredLayoutId,
      fixture.seats.tripleSeatId,
      {
        status: 'paid',
        createdAt: new Date(now - 600_000),
        confirmedAt: new Date(now - 540_000),
        paymentExpiresAt: new Date(now - 120_000),
        expiresAt: new Date(now - 60_000),
        paidAt: new Date(now - 500_000),
      },
    );

    const res = await request(app)
      .get(`/api/v1/catalog/showtimes/${fixture.showtimeId}/seats`)
      .expect(200);

    expect(res.body.data).toMatchObject({
      showtimeId: fixture.showtimeId,
      layoutId: fixture.retiredLayoutId,
      version: 1,
      gridRows: 5,
      gridCols: 8,
      capacity: 7, // single(1) + couple(2) + triple(3) + inactive(1); physical capacity includes inactive seats
    });

    for (const seat of res.body.data.seats) {
      expect(seat).not.toHaveProperty('owner');
      expect(seat).not.toHaveProperty('contactEmail');
    }
    const byId = new Map(
      (res.body.data.seats as Array<Record<string, unknown>>).map((s) => [s.id, s]),
    );
    expect(byId.get(fixture.seats.singleSeatId)).toMatchObject({
      width: 1,
      maxOccupancy: 1,
      availability: 'available',
    });
    expect(byId.get(fixture.seats.coupleSeatId)).toMatchObject({
      width: 2,
      maxOccupancy: 2,
      availability: 'held',
    });
    expect(byId.get(fixture.seats.tripleSeatId)).toMatchObject({
      width: 3,
      maxOccupancy: 3,
      availability: 'sold',
    });
    expect(byId.get(fixture.seats.inactiveSeatId)).toMatchObject({
      status: 'inactive',
      availability: 'unavailable',
    });
    expect(JSON.stringify(res.body.data)).not.toContain('private@example.com');
  });

  it('GET /catalog/showtimes/:id/seats returns 404 for hidden screenings and works with #147 order fixture', async () => {
    const { order } = await createOrderFixture(db);
    await db('rooms').update({ status: 'active' });
    await db('movies').update({
      status: 'published',
      duration_minutes: 90,
      release_date: '2026-01-01',
      age_rating: 'T13',
      poster_url: 'https://img.example/p.jpg',
    });
    await db.transaction((trx) =>
      new OrdersRepository(db).with(trx).create({ ...order, ...priceBill(order) }),
    );

    const res = await request(app)
      .get(`/api/v1/catalog/showtimes/${order.showtimeId}/seats`)
      .expect(200);
    expect(res.body.data.seats[0]).toMatchObject({
      id: order.seats[0]!.seatId,
      availability: 'held',
    });

    await db('showtimes')
      .where({ id: order.showtimeId })
      .update({ status: 'draft', published_at: null });
    const hidden = await request(app)
      .get(`/api/v1/catalog/showtimes/${order.showtimeId}/seats`)
      .expect(404);
    expect(hidden.body.code).toBe('SEAT.SHOWTIME_NOT_FOUND');
  });
});
