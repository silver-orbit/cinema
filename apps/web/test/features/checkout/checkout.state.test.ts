import { serverTime } from '@/lib/server-time';
import { checkoutSchema } from '@repo/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CheckoutResponseData } from '@/api/generated/model';
import {
  buildEditOrderPath,
  buildReselectSeatsPath,
  checkoutRedirector,
  getOrderCheckoutQueryKey,
  isValidOrderId,
  parsePayosReturnHint,
  redirectToExternalCheckoutUrl,
} from '@/features/checkout/checkout.navigation';
import {
  orderEditable,
  deriveCheckoutPhase,
  deriveTicketState,
  formatRemainingDuration,
  getActiveDeadline,
  getCrossedBoundaryMs,
  splitCheckoutItems,
} from '@/features/checkout/checkout.state';

const baseNow = Date.parse('2026-12-20T03:00:00.000Z');

function makeCheckout(overrides: Partial<CheckoutResponseData> = {}): CheckoutResponseData {
  const value: CheckoutResponseData = {
    ticketsIssuedAt: null,
    availableActions: [],
    cancellationPolicy: {
      refundable: false,
      deadline: null,
      refundPercent: null,
      refundAmount: null,
    },
    orderId: '4aade7a2-d45b-4a36-83df-f060bf1dbd5e',
    bookingCode: 'C8A3B4J5X2',
    status: 'pending',
    version: 1,
    expiresAt: '2026-12-20T03:05:00.000Z',
    paymentExpiresAt: null,
    currency: 'VND',
    totalAmount: 210000,
    screening: {
      showtimeId: 'fdb02719-bdc6-4855-b25c-71889da36724',
      cinemaName: 'CTS Demo Cinema',
      roomName: 'Room 1',
      movieTitle: 'Stellar Odyssey',
      startAt: '2026-12-20T12:00:00.000Z',
    },
    items: [
      {
        kind: 'seat',
        seatId: 'c4651616-c596-427b-8837-623f9a476002',
        label: 'A1',
        seatTypeCode: 'COUPLE',
        maxOccupancy: 2,
        quantity: 1,
        unitAmount: 150000,
        lineAmount: 150000,
      },
      {
        kind: 'concession',
        concessionId: 'a1a99e69-b99a-4ae6-a63e-71d08f93a60f',
        label: 'Cola',
        quantity: 2,
        unitAmount: 30000,
        lineAmount: 60000,
      },
    ],
    ...overrides,
  };
  checkoutSchema.parse(value);
  return value;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('checkout.state', () => {
  it.each([-300000, 300000])('allows editing until the server deadline at offset %i ms', (skew) => {
    const order = makeCheckout({ expiresAt: new Date(baseNow + 1000).toISOString() });
    const sample = {
      data: { timestamp: new Date(baseNow).toISOString() },
      dataUpdatedAt: baseNow + skew,
    };
    const now = (elapsed: number) => serverTime(sample, sample.dataUpdatedAt + elapsed);
    expect(orderEditable(order, order.screening.showtimeId, now(999))).toBe(true);
    expect(orderEditable(order, order.screening.showtimeId, now(1000))).toBe(false);
    expect(deriveCheckoutPhase(order, now(1000))).toBe('expired');
  });

  it('derives every phase directly from server timestamps without adding extra minutes', () => {
    const pending = makeCheckout({
      status: 'pending',
      expiresAt: '2026-12-20T03:05:00.000Z',
    });
    expect(deriveCheckoutPhase(pending, baseNow)).toBe('pending');
    expect(deriveCheckoutPhase(pending, Date.parse('2026-12-20T03:05:00.000Z'))).toBe('expired');

    const pendingPayment = makeCheckout({
      status: 'pending_payment',
      version: 2,
      paymentExpiresAt: '2026-12-20T03:04:00.000Z',
      expiresAt: '2026-12-20T03:05:00.000Z',
    });
    expect(deriveCheckoutPhase(pendingPayment, baseNow)).toBe('pending_payment_active');
    expect(deriveCheckoutPhase(pendingPayment, Date.parse('2026-12-20T03:04:00.000Z'))).toBe(
      'pending_payment_reconciling',
    );
    expect(deriveCheckoutPhase(pendingPayment, Date.parse('2026-12-20T03:04:59.000Z'))).toBe(
      'pending_payment_reconciling',
    );
    expect(deriveCheckoutPhase(pendingPayment, Date.parse('2026-12-20T03:05:00.000Z'))).toBe(
      'expired',
    );

    // Paid never expires even after expiresAt passes.
    const paid = makeCheckout({
      status: 'paid',
      version: 3,
      paymentExpiresAt: '2026-12-20T03:04:00.000Z',
      expiresAt: '2026-12-20T03:05:00.000Z',
    });
    expect(deriveCheckoutPhase(paid, Date.parse('2026-12-20T05:00:00.000Z'))).toBe('paid');

    expect(deriveCheckoutPhase(makeCheckout({ status: 'cancelled' }), baseNow)).toBe('cancelled');
    expect(deriveCheckoutPhase(makeCheckout({ status: 'expired' }), baseNow)).toBe('expired');
  });

  it('picks the right countdown deadline per phase and formats remaining time', () => {
    const pending = makeCheckout({ status: 'pending', expiresAt: '2026-12-20T03:05:00.000Z' });
    expect(getActiveDeadline(pending, 'pending')).toMatchObject({
      targetIso: '2026-12-20T03:05:00.000Z',
      label: 'Hold expires in',
    });

    const pay = makeCheckout({
      status: 'pending_payment',
      paymentExpiresAt: '2026-12-20T03:04:00.000Z',
      expiresAt: '2026-12-20T03:05:00.000Z',
    });
    expect(getActiveDeadline(pay, 'pending_payment_active')).toMatchObject({
      targetIso: '2026-12-20T03:04:00.000Z',
      label: 'Checkout closes in',
    });
    expect(getActiveDeadline(pay, 'pending_payment_reconciling')).toMatchObject({
      targetIso: '2026-12-20T03:05:00.000Z',
      label: 'Verification ends in',
    });

    expect(getActiveDeadline(pay, 'paid')).toBeNull();
    expect(getActiveDeadline(pay, 'expired')).toBeNull();
    expect(getActiveDeadline(pay, 'cancelled')).toBeNull();

    expect(formatRemainingDuration(0)).toBe('00:00');
    expect(formatRemainingDuration(-5000)).toBe('00:00');
    expect(formatRemainingDuration(59_200)).toBe('01:00');
    expect(formatRemainingDuration(59_000)).toBe('00:59');
    expect(formatRemainingDuration(300_000)).toBe('05:00');
    expect(formatRemainingDuration(3_661_000)).toBe('01:01:01');
  });

  it('detects crossed deadline boundaries and splits seat/concession totals', () => {
    const pay = makeCheckout({
      status: 'pending_payment',
      paymentExpiresAt: '2026-12-20T03:04:00.000Z',
      expiresAt: '2026-12-20T03:05:00.000Z',
    });
    expect(getCrossedBoundaryMs(pay, baseNow)).toBeNull();
    expect(getCrossedBoundaryMs(pay, Date.parse('2026-12-20T03:04:00.000Z'))).toBe(
      Date.parse('2026-12-20T03:04:00.000Z'),
    );
    expect(getCrossedBoundaryMs(pay, Date.parse('2026-12-20T03:05:00.000Z'))).toBe(
      Date.parse('2026-12-20T03:05:00.000Z'),
    );

    const split = splitCheckoutItems(pay.items);
    expect(split.seats).toHaveLength(1);
    expect(split.concessions).toHaveLength(1);
    expect(split.seatsSubtotal).toBe(150000);
    expect(split.concessionsSubtotal).toBe(60000);
    expect(split.totalConcessionPortions).toBe(2);
  });
});

describe('checkout.navigation', () => {
  it('validates order UUIDs, builds edit/reselect links without tokens, and shares query key', () => {
    const order = makeCheckout();
    expect(isValidOrderId(order.orderId)).toBe(true);
    expect(isValidOrderId('not-a-uuid')).toBe(false);
    expect(isValidOrderId(undefined)).toBe(false);

    expect(getOrderCheckoutQueryKey(order.orderId)).toEqual([`/orders/${order.orderId}`]);
    expect(buildEditOrderPath(order)).toBe(
      `/showtimes/${order.screening.showtimeId}/seats?orderId=${order.orderId}&version=1`,
    );
    expect(buildReselectSeatsPath(order.screening.showtimeId)).toBe(
      `/showtimes/${order.screening.showtimeId}/seats`,
    );
  });

  it('parses PayOS return/cancel query hints safely and validates redirect URLs', () => {
    expect(parsePayosReturnHint('')).toBeNull();
    expect(parsePayosReturnHint('?code=00&status=PAID&cancel=false&orderCode=123')).toBe('return');
    expect(parsePayosReturnHint('?payment=return')).toBe('return');
    expect(parsePayosReturnHint('?code=00&status=CANCELLED&cancel=true')).toBe('cancel');
    expect(parsePayosReturnHint('?payment=cancel')).toBe('cancel');

    const assignSpy = vi.spyOn(checkoutRedirector, 'assign').mockImplementation(() => {});
    expect(redirectToExternalCheckoutUrl('https://pay.payos.vn/web/abc123')).toBe(true);
    expect(assignSpy).toHaveBeenCalledWith('https://pay.payos.vn/web/abc123');

    assignSpy.mockClear();
    expect(redirectToExternalCheckoutUrl('javascript:alert(1)')).toBe(false);
    expect(redirectToExternalCheckoutUrl('not a url')).toBe(false);
    expect(assignSpy).not.toHaveBeenCalled();
  });
});

it('keeps checkout closed during both grace and reconciliation until expiry', () => {
  const order = makeCheckout({
    status: 'pending_payment',
    paymentExpiresAt: new Date(baseNow + 5 * 60_000).toISOString(),
    expiresAt: new Date(baseNow + 7 * 60_000).toISOString(),
  });
  expect(deriveCheckoutPhase(order, baseNow + 299_999)).toBe('pending_payment_active');
  for (const ms of [300_000, 359_999, 360_000, 419_999]) {
    expect(deriveCheckoutPhase(order, baseNow + ms)).toBe('pending_payment_reconciling');
  }
  expect(deriveCheckoutPhase(order, baseNow + 420_000)).toBe('expired');
});

describe('deriveTicketState', () => {
  it.each(['', 'invalid-date'])(
    'withholds the ticket link for an invalid issue time %j',
    (ticketsIssuedAt) => {
      const order = makeCheckout({
        status: 'paid',
        ticketsIssuedAt,
        availableActions: ['view_tickets'],
      });
      expect(deriveTicketState(order)).toBe('unknown');
    },
  );

  it('requires server permission before showing issued tickets', () => {
    const paid = makeCheckout({ status: 'paid' });
    expect(deriveTicketState(paid)).toBe('preparing');
    const issued = { ...paid, ticketsIssuedAt: new Date().toISOString() };
    expect(deriveTicketState(issued)).toBe('unknown');
    expect(deriveTicketState({ ...issued, availableActions: ['view_tickets'] })).toBe('ready');
  });
});
