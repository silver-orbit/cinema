import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/client';
import {
  FIXTURE_CINEMAS,
  getAdminOrderDetail,
  KNOWN_ORDER_ID,
  listAdminOrders,
} from '@/features/orders-admin/orders.fixture';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';

const DAY_MS = 24 * 60 * 60 * 1000;
// End a day ahead: before 05:00 the business date is still yesterday.
const wide = () => ({
  from: businessToday(new Date(Date.now() - 400 * DAY_MS)),
  to: businessToday(new Date(Date.now() + DAY_MS)),
});

describe('orders fixture', () => {
  it('is deterministic and covers every status, guests and zero-concession orders', async () => {
    const all = await listAdminOrders({ ...wide(), page: 1, pageSize: 100 });
    expect(all.meta.total).toBe(60);
    const statuses = new Set(all.data.map((o) => o.status));
    for (const s of ['pending', 'pending_payment', 'paid', 'expired', 'cancelled']) {
      expect(statuses.has(s as never)).toBe(true);
    }
    expect(all.data.some((o) => o.isGuest)).toBe(true);
    expect(all.data.some((o) => !o.isGuest)).toBe(true);
    expect(all.data.some((o) => o.concessionCount === 0)).toBe(true);
    expect(new Set(all.data.map((o) => o.cinemaId)).size).toBe(3);

    const again = await listAdminOrders({ ...wide(), page: 1, pageSize: 100 });
    expect(again.data.map((o) => o.orderId)).toEqual(all.data.map((o) => o.orderId));
  });

  it('filters by cinema, status, booking code and date range, then paginates', async () => {
    const cinema = FIXTURE_CINEMAS[0].id;
    const paid = await listAdminOrders({
      ...wide(),
      cinemaId: cinema,
      status: 'paid',
      page: 1,
      pageSize: 100,
    });
    expect(paid.data.length).toBeGreaterThan(0);
    expect(paid.data.every((o) => o.cinemaId === cinema && o.status === 'paid')).toBe(true);

    const code = paid.data[0].bookingCode.slice(0, 5);
    const found = await listAdminOrders({ ...wide(), q: code, page: 1 });
    expect(found.data.every((o) => o.bookingCode.includes(code))).toBe(true);

    const farPast = await listAdminOrders({
      from: '2000-01-01',
      to: '2000-01-31',
      page: 1,
    });
    expect(farPast.meta.total).toBe(0);

    const page1 = await listAdminOrders({ ...wide(), page: 1 });
    const page2 = await listAdminOrders({ ...wide(), page: 2 });
    expect(page1.data).toHaveLength(10);
    expect(page2.data).toHaveLength(10);
    expect(page1.data[0].orderId).not.toBe(page2.data[0].orderId);
  });

  it('returns detail, hides unknown ids and out-of-scope cinemas as 404', async () => {
    const detail = await getAdminOrderDetail(KNOWN_ORDER_ID);
    expect(detail.orderId).toBe(KNOWN_ORDER_ID);
    expect(detail.items.length).toBeGreaterThan(0);

    await expect(getAdminOrderDetail('0d000000-0000-4000-8000-999999999999')).rejects.toMatchObject(
      {
        status: 404,
      },
    );
    const otherCinema = FIXTURE_CINEMAS.find((c) => c.id !== detail.cinemaId)!.id;
    const err = await getAdminOrderDetail(KNOWN_ORDER_ID, otherCinema).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(404);
  });

  it('syncs list and detail when given real API cinemas outside FIXTURE_CINEMAS', async () => {
    const realCinema = { id: 'f1111111-1111-4111-8111-111111111111', name: 'Cinema Real' };
    const otherReal = { id: 'f2222222-2222-4222-8222-222222222222', name: 'Cinema Other' };

    const list = await listAdminOrders(
      { ...wide(), cinemaId: realCinema.id, page: 1, pageSize: 10 },
      { cinemas: [realCinema] },
    );
    expect(list.meta.total).toBe(60);
    expect(list.data[0].cinemaId).toBe(realCinema.id);
    expect(list.data[0].cinemaName).toBe(realCinema.name);

    const detail = await getAdminOrderDetail(list.data[0].orderId, realCinema.id, {
      cinemas: [realCinema],
    });
    expect(detail.cinemaId).toBe(realCinema.id);

    await expect(
      getAdminOrderDetail(list.data[0].orderId, otherReal.id, { cinemas: [realCinema] }),
    ).rejects.toMatchObject({ status: 404 });
  });
});
