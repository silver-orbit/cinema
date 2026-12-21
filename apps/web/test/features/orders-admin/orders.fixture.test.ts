import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/client';
import {
  DEMO_ORDER_IDS,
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

describe('order detail collection/activity invariants', () => {
  it('collection only exists on paid orders, always after paidAt, activity ascending', async () => {
    const all = await listAdminOrders({ ...wide(), page: 1, pageSize: 100 });
    const details = await Promise.all(all.data.map((o) => getAdminOrderDetail(o.orderId)));
    for (const d of details) {
      if (d.status !== 'paid') {
        expect(d.collection.tickets).toBeNull();
        expect(d.collection.concessions).toBeNull();
        expect(d.tickets.every((t) => t.handedOverAt === null)).toBe(true);
      }
      for (const entry of [d.collection.tickets, d.collection.concessions]) {
        if (entry) {
          expect(new Date(entry.collectedAt).getTime()).toBeGreaterThan(
            new Date(d.paidAt!).getTime(),
          );
          expect(entry.collectedBy.length).toBeGreaterThan(0);
        }
      }
      if (d.concessionCount === 0) {
        expect(d.collection.concessions).toBeNull();
      }
      expect(d.tickets).toHaveLength(d.seatCount);
      const ats = d.activity.map((e) => e.at);
      expect([...ats].sort()).toEqual(ats);
      // check-in stays independent of hand-over across the dataset
      const handed = d.tickets.filter((t) => t.handedOverAt !== null);
      const checked = d.tickets.filter((t) => t.checkedInAt !== null);
      if (d.collection.tickets === null) {
        expect(handed).toHaveLength(0);
      }
      void checked;
    }
  });

  it('DEMO_ORDER_IDS cover not collected, partial, full and no concessions', async () => {
    const notCollected = await getAdminOrderDetail(DEMO_ORDER_IDS.notCollected);
    expect(notCollected.status).toBe('paid');
    expect(notCollected.collection.tickets).toBeNull();
    expect(notCollected.collection.concessions).toBeNull();
    expect(notCollected.concessionCount).toBeGreaterThan(0);

    const partial = await getAdminOrderDetail(DEMO_ORDER_IDS.partial);
    expect(partial.status).toBe('paid');
    expect(partial.collection.tickets).not.toBeNull();
    expect(partial.collection.concessions).toBeNull();
    expect(partial.concessionCount).toBeGreaterThan(0);

    const full = await getAdminOrderDetail(DEMO_ORDER_IDS.full);
    expect(full.status).toBe('paid');
    expect(full.collection.tickets).not.toBeNull();
    expect(full.collection.concessions).not.toBeNull();

    const noConcessions = await getAdminOrderDetail(DEMO_ORDER_IDS.noConcessions);
    expect(noConcessions.status).toBe('paid');
    expect(noConcessions.concessionCount).toBe(0);
    expect(noConcessions.collection.concessions).toBeNull();
  });

  it('shows check-in independent of hand-over in the dataset', async () => {
    const all = await listAdminOrders({ ...wide(), page: 1, pageSize: 100 });
    const details = await Promise.all(all.data.map((o) => getAdminOrderDetail(o.orderId)));
    const allTickets = details.flatMap((d) => d.tickets);
    expect(allTickets.some((t) => t.handedOverAt === null && t.checkedInAt !== null)).toBe(true);
    expect(allTickets.some((t) => t.handedOverAt !== null && t.checkedInAt === null)).toBe(true);
  });
});
