import { describe, expect, it } from 'vitest';
import {
  DEMO_ORDER_IDS,
  FIXTURE_CINEMAS,
  getAdminOrderDetail,
  listAdminOrders,
} from '@/features/orders-admin/orders.fixture';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';

const today = businessToday();
const daysAgo = (n: number) =>
  new Date(Date.parse(`${today}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);

describe('admin orders fixtures (#280 contract)', () => {
  it('lists orders filtered by booking date, status, cinema, and keyword (code or customer name)', async () => {
    const res = await listAdminOrders({
      from: daysAgo(30),
      to: today,
      page: 1,
      limit: 20,
    });
    expect(res.data.length).toBeGreaterThan(0);
    expect(res.meta.limit).toBe(20);
    expect(res.data[0].startAt).toBeTruthy();

    const sample = res.data[0];
    const byCode = await listAdminOrders({
      from: daysAgo(30),
      to: today,
      q: sample.bookingCode,
      page: 1,
    });
    expect(byCode.data.some((o) => o.orderId === sample.orderId)).toBe(true);

    const byName = await listAdminOrders({
      from: daysAgo(30),
      to: today,
      q: sample.customerName,
      page: 1,
    });
    expect(byName.data.every((o) => o.customerName === sample.customerName)).toBe(true);
  });

  it('sorts orders by totalAmount descending when requested', async () => {
    const res = await listAdminOrders({
      from: daysAgo(30),
      to: today,
      sort: 'totalAmount',
      page: 1,
      limit: 20,
    });
    expect(res.data.length).toBeGreaterThan(1);
    expect(res.data[0].totalAmount).toBeGreaterThanOrEqual(res.data[1].totalAmount);
  });

  it('provides a partially checked-in paid order with concessions collected', async () => {
    const detail = await getAdminOrderDetail(DEMO_ORDER_IDS.partialCheckIn);
    expect(detail.status).toBe('paid');
    expect(detail.tickets.some((t) => t.status === 'checked_in' && t.checkedInBy)).toBe(true);
    expect(detail.tickets.some((t) => t.status === 'issued' && !t.checkedInAt)).toBe(true);
    expect(detail.concessionsCollectedAt).not.toBeNull();
    expect(detail.timeline.some((e) => e.type === 'concessions_collected')).toBe(true);
    expect(detail.timeline.some((e) => e.type === 'ticket_checked_in')).toBe(true);
  });

  it('provides a cancelled order with two refund requests, cancelled tickets, and no concessions', async () => {
    const detail = await getAdminOrderDetail(DEMO_ORDER_IDS.twoRefundsNoConcessions);
    expect(detail.status).toBe('cancelled');
    expect(detail.concessionCount).toBe(0);
    expect(detail.refunds).toHaveLength(2);
    expect(detail.tickets.every((t) => t.status === 'cancelled')).toBe(true);
    expect(detail.timeline.some((e) => e.type === 'refund_requested')).toBe(true);
    expect(detail.timeline.some((e) => e.type === 'refund_completed')).toBe(true);
  });

  it('throws 404 when a manager requests an order from another cinema', async () => {
    const detail = await getAdminOrderDetail(DEMO_ORDER_IDS.partialCheckIn);
    const otherCinema = FIXTURE_CINEMAS.find((c) => c.id !== detail.cinemaId)!;
    await expect(
      getAdminOrderDetail(DEMO_ORDER_IDS.partialCheckIn, otherCinema.id),
    ).rejects.toMatchObject({ status: 404 });
  });
});
