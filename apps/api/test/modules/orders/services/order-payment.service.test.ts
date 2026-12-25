import { paymentWindow } from '@/modules/orders/services/order.policy';
import type {
  ConfirmOrderPaymentWindow,
  Order,
  OrderDetail,
  OrderOwner,
  PricedBill,
} from '@/modules/orders/model/orders.model';
import type { OrdersRepository } from '@/modules/orders/model/orders.repository';
import { OrderNotFoundException } from '@/modules/orders/orders.errors';
import { OrderPaymentService } from '@/modules/orders/services/order-payment.service';
import type { OrderSelectionService } from '@/modules/orders/services/order-selection.service';
import type { OrderPaymentRequest, OrderPayments } from '@/modules/orders/services/orders.ports';
import { ShowtimeException, type Showtime } from '@/modules/showtimes';
import { GatewayTimeoutException } from '@repo/backend';
import { MAX_ORDER_TOTAL_VND } from '@repo/contracts';
import type { Db } from '@repo/backend/database';
import { transactionRepo } from '@test/support/fakes/transaction';
import type { Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

const baseNow = new Date('2026-12-20T10:00:00.000Z');
const minutesFromNow = (minutes: number) => new Date(baseNow.getTime() + minutes * 60_000);

const owner: OrderOwner = {
  userId: '0195f1b2-0000-7000-8000-000000000010',
  guestSessionHash: null,
};

function makeShowtime(overrides: Partial<Showtime> = {}): Showtime {
  return {
    id: '0195f1b2-0000-7000-8000-000000000020',
    cinemaId: '0195f1b2-0000-7000-8000-000000000021',
    roomId: '0195f1b2-0000-7000-8000-000000000022',
    layoutId: '0195f1b2-0000-7000-8000-000000000023',
    movieId: '0195f1b2-0000-7000-8000-000000000025',
    movieVersionId: '0195f1b2-0000-7000-8000-000000000024',
    showDate: '2026-12-20',
    durationMinutes: 90,
    prerollMinutes: 0,
    startAt: minutesFromNow(60),
    endAt: minutesFromNow(150),
    blockedUntil: minutesFromNow(165),
    salesOpenAt: minutesFromNow(-120),
    salesCloseAt: minutesFromNow(60),
    status: 'published',
    publishedAt: minutesFromNow(-180),
    cancelledAt: null,
    cancelReason: null,
    cancelNote: null,
    createdAt: minutesFromNow(-240),
    updatedAt: minutesFromNow(-180),
    ...overrides,
  };
}

function makeOrderDetail(
  overrides: Partial<Omit<OrderDetail, 'userId' | 'guestSessionHash'>> = {},
): OrderDetail {
  const seatId = '0195f1b2-0000-7000-8000-000000000030';
  const concessionId = '0195f1b2-0000-7000-8000-000000000031';
  return {
    id: '0195f1b2-0000-7000-8000-000000000001',
    bookingCode: 'BK20261220AA',
    showtimeId: '0195f1b2-0000-7000-8000-000000000020',
    ...owner,
    contactName: 'Alice',
    contactEmail: 'alice@example.com',
    cinemaName: 'Cinema Central',
    roomName: 'Room 1',
    movieTitle: 'Interstellar',
    startAt: minutesFromNow(60),
    status: 'pending',
    version: 1,
    totalAmount: 210_000,
    idempotencyKey: randomUUID(),
    requestHash: 'hash-1',
    expiresAt: minutesFromNow(4),
    timingPolicy: 'legacy',
    confirmedAt: null,
    paymentExpiresAt: null,
    paidAt: null,
    cancelledAt: null,
    createdAt: minutesFromNow(-1),
    updatedAt: minutesFromNow(-1),
    cinemaId: '0195f1b2-0000-7000-8000-000000000021',
    cancellationTiers: [{ hours: 24, percent: 80 }],
    concessionsCollectedAt: null,
    concessionsCollectedBy: null,
    seats: [
      {
        seatId,
        layoutId: '0195f1b2-0000-7000-8000-000000000023',
        seatLabel: 'A1',
        seatTypeCode: 'COUPLE',
        maxOccupancy: 2,
        unitAmount: 150_000,
      },
    ],
    concessions: [
      {
        concessionId,
        concessionName: 'Cola',
        quantity: 2,
        unitAmount: 30_000,
      },
    ],
    ...overrides,
  };
}

function createHarness(options?: {
  now?: Date;
  show?: Showtime;
  initialOrder?: OrderDetail;
  lockedOrder?: OrderDetail;
  quotedSeats?: OrderDetail['seats'];
  quotedConcessions?: OrderDetail['concessions'];
}) {
  const trx = {} as Knex.Transaction;
  let inTransaction = false;
  let currentNow = options?.now ?? baseNow;
  let stored = options?.initialOrder ?? makeOrderDetail();
  const lockedOverride = options?.lockedOrder;
  const show = options?.show ?? makeShowtime();

  const db = {
    transaction: vi.fn(async <T>(fn: (trx: Knex.Transaction) => Promise<T>) => {
      inTransaction = true;
      try {
        return await fn(trx);
      } finally {
        inTransaction = false;
      }
    }),
  } as unknown as Db;

  const confirmCalls: ConfirmOrderPaymentWindow[] = [];

  const orders = {
    now: vi.fn(async () => currentNow),
    findOwned: vi.fn(async (id: string, caller: OrderOwner) => {
      if (id !== stored.id || caller.userId !== stored.userId) return undefined;
      return stored;
    }),
    findOwnedState: vi.fn(async () => stored),
    lockOwnedDetail: vi.fn(async (id: string, caller: OrderOwner) => {
      const target = lockedOverride ?? stored;
      if (id !== target.id || caller.userId !== target.userId) return undefined;
      stored = target;
      return stored;
    }),
    updateBill: vi.fn(async (current: OrderDetail, bill: PricedBill) => {
      stored = { ...current, ...bill, version: current.version + 1 };
      return stored;
    }),
    confirmPending: vi.fn(
      async ({ id, version }: Order, salesCloseAt: Date): Promise<Order | undefined> => {
        if (stored.id !== id || stored.status !== 'pending' || stored.version !== version) {
          return undefined;
        }
        const window = paymentWindow(stored, currentNow, salesCloseAt);
        if (!window) return undefined;
        confirmCalls.push(window);
        stored = {
          ...stored,
          status: 'pending_payment',
          version: stored.version + 1,
          confirmedAt: window.confirmedAt,
          paymentExpiresAt: window.paymentExpiresAt,
          expiresAt: window.expiresAt,
          updatedAt: currentNow,
        };
        return stored;
      },
    ),
  };

  const selection = {
    lockScreening: vi.fn(async () => ({
      show,
      venue: { cinemaName: stored.cinemaName, roomName: stored.roomName },
      movieTitle: stored.movieTitle,
      dimension: '2D' as const,
      experience: 'STANDARD' as const,
    })),
    quote: vi.fn(async () => ({
      seats: options?.quotedSeats ?? stored.seats,
      concessions: options?.quotedConcessions ?? stored.concessions,
    })),
  };

  const paymentCalls: { input: OrderPaymentRequest; duringTransaction: boolean }[] = [];
  const createLink = vi.fn<OrderPayments['createLink']>(async (input) => {
    paymentCalls.push({ input, duringTransaction: inTransaction });
    return {
      paymentId: '0195f1b2-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
      status: 'pending' as const,
      checkoutUrl: 'https://pay.payos.vn/web/0195f1b23c4d7e8f9a0b1c2d3e4f5a6b',
      qr: {
        format: 'url' as const,
        data: 'https://pay.payos.vn/web/0195f1b23c4d7e8f9a0b1c2d3e4f5a6b',
        bankBin: null,
        accountNumber: null,
        accountName: null,
        transferNote: null,
      },
    };
  });
  const payments: OrderPayments = { createLink, cancel: vi.fn() };

  const service = new OrderPaymentService(
    db,
    transactionRepo(trx, orders) as unknown as OrdersRepository,
    selection as unknown as OrderSelectionService,
    payments,
  );

  return {
    service,
    orders,
    selection,
    createLink,
    confirmCalls,
    paymentCalls,
    getStored: () => stored,
    setNow: (next: Date) => {
      currentNow = next;
    },
  };
}

describe('OrderPaymentService', () => {
  it.each([
    [5, 'ORDER.PAYMENT_EXPIRED'],
    [6, 'ORDER.EXPIRED'],
  ] as const)('rejects a response at minute %i', async (minutes, code) => {
    const h = createHarness();
    h.createLink.mockImplementationOnce(async () => {
      h.setNow(minutesFromNow(minutes));
      return {
        status: 'pending',
        paymentId: randomUUID(),
        checkoutUrl: 'https://example.org/link',
        qr: null,
      };
    });
    await expect(h.service.confirm(owner, h.getStored().id, 1)).rejects.toMatchObject({ code });
    expect(h.getStored().expiresAt).toEqual(minutesFromNow(6));
    await expect(h.service.confirm(owner, h.getStored().id, 1)).rejects.toMatchObject({ code });
    expect(h.createLink).toHaveBeenCalledOnce();
  });
  it('checks the shorter provider deadline without changing the hold', async () => {
    const h = createHarness();
    h.createLink.mockResolvedValueOnce({
      status: 'pending',
      paymentId: randomUUID(),
      checkoutUrl: 'https://example.org/link',
      checkoutExpiresAt: baseNow,
      qr: null,
    });
    await expect(h.service.confirm(owner, h.getStored().id, 1)).rejects.toMatchObject({
      code: 'ORDER.PAYMENT_EXPIRED',
    });
    expect(h.getStored().expiresAt).toEqual(minutesFromNow(6));
  });
  it.each([
    [4, 'ORDER.EXPIRED'],
    [2, 'ORDER.SALES_CLOSED'],
  ] as const)('rejects %s minutes of lock wait during the quote with %s', async (minutes, code) => {
    const show = makeShowtime({ salesCloseAt: minutesFromNow(minutes === 2 ? 2 : 60) });
    const harness = createHarness({ show });
    const order = harness.getStored();
    vi.mocked(harness.selection.quote).mockImplementationOnce(async () => {
      harness.setNow(minutesFromNow(minutes));
      return { seats: order.seats, concessions: order.concessions };
    });

    await expect(harness.service.confirm(owner, order.id, order.version)).rejects.toMatchObject({
      code,
    });
    expect(harness.confirmCalls).toHaveLength(0);
    expect(harness.paymentCalls).toHaveLength(0);
  });

  it('confirms a pending order once, commits before calling payment, and sends paymentExpiresAt (not seat hold expiresAt)', async () => {
    const show = makeShowtime({ salesCloseAt: minutesFromNow(3) });
    const harness = createHarness({ show });

    const result = await harness.service.confirm(owner, harness.getStored().id, 1, 'req-confirm-1');

    const saved = harness.getStored();
    expect(saved.status).toBe('pending_payment');
    expect(saved.version).toBe(2);
    expect(saved.confirmedAt).toEqual(baseNow);
    // Capped at salesCloseAt (3 minutes), with 1 extra reconciliation minute for seat hold.
    expect(saved.paymentExpiresAt).toEqual(minutesFromNow(3));
    expect(saved.expiresAt).toEqual(minutesFromNow(4));

    expect(harness.paymentCalls).toEqual([
      {
        duringTransaction: false,
        input: {
          orderId: saved.id,
          amount: 210_000,
          expiresAt: minutesFromNow(3),
          requestId: 'req-confirm-1',
        },
      },
    ]);
    expect(result).toEqual({
      paymentId: '0195f1b2-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
      checkoutUrl: 'https://pay.payos.vn/web/0195f1b23c4d7e8f9a0b1c2d3e4f5a6b',
      paymentExpiresAt: minutesFromNow(3),
      qr: {
        format: 'url',
        data: 'https://pay.payos.vn/web/0195f1b23c4d7e8f9a0b1c2d3e4f5a6b',
        bankBin: null,
        accountNumber: null,
        accountName: null,
        transferNote: null,
      },
    });
  });

  it('passes checkoutExpiresAt through with qr when the provider deadline is shorter', async () => {
    const harness = createHarness();
    const sooner = minutesFromNow(2);
    harness.createLink.mockResolvedValueOnce({
      status: 'pending',
      paymentId: randomUUID(),
      checkoutUrl: 'https://example.org/link',
      checkoutExpiresAt: sooner,
      qr: {
        format: 'url' as const,
        data: 'https://example.org/link',
        bankBin: null,
        accountNumber: null,
        accountName: null,
        transferNote: null,
      },
    });

    const result = await harness.service.confirm(owner, harness.getStored().id, 1);

    expect(result.checkoutExpiresAt).toEqual(sooner);
    expect(result.qr?.format).toBe('url');
  });

  it('reuses the existing window on concurrent double-confirm without re-updating or extending deadline', async () => {
    const confirmedOrder = makeOrderDetail({
      status: 'pending_payment',
      version: 2,
      confirmedAt: baseNow,
      paymentExpiresAt: minutesFromNow(5),
      expiresAt: minutesFromNow(6),
    });
    // Initial snapshot saw pending v1, but after acquiring the screening & order lock it is already pending_payment v2.
    const harness = createHarness({
      initialOrder: makeOrderDetail({ status: 'pending', version: 1 }),
      lockedOrder: confirmedOrder,
      now: minutesFromNow(1),
    });

    const result = await harness.service.confirm(owner, confirmedOrder.id, 1);

    expect(harness.confirmCalls).toHaveLength(0);
    expect(harness.paymentCalls[0]?.input.expiresAt).toEqual(minutesFromNow(5));
    expect(result.paymentExpiresAt).toEqual(minutesFromNow(5));
  });

  it('allows retries after an upstream timeout with either the previous pending version or confirmed version without extending time', async () => {
    const harness = createHarness();
    harness.createLink.mockRejectedValueOnce(new GatewayTimeoutException());

    await expect(
      harness.service.confirm(owner, harness.getStored().id, 1, 'req-timeout'),
    ).rejects.toBeInstanceOf(GatewayTimeoutException);

    // Order was already committed as pending_payment v2 before the timeout.
    const committedWindow = harness.getStored().paymentExpiresAt!;
    expect(harness.getStored().status).toBe('pending_payment');
    expect(harness.getStored().version).toBe(2);

    // Advance clock by 2 minutes — retry must NOT extend paymentExpiresAt.
    harness.setNow(minutesFromNow(2));

    const retryWithOldVersion = await harness.service.confirm(owner, harness.getStored().id, 1);
    const retryWithNewVersion = await harness.service.confirm(owner, harness.getStored().id, 2);

    expect(harness.confirmCalls).toHaveLength(1);
    expect(retryWithOldVersion.paymentExpiresAt).toEqual(committedWindow);
    expect(retryWithNewVersion.paymentExpiresAt).toEqual(committedWindow);
  });

  it('rejects opening a link once in the 1-minute reconciliation window', async () => {
    const inReconciliation = makeOrderDetail({
      status: 'pending_payment',
      version: 2,
      confirmedAt: minutesFromNow(-5),
      paymentExpiresAt: baseNow,
      expiresAt: minutesFromNow(1),
    });
    const harness = createHarness({ initialOrder: inReconciliation, now: baseNow });

    await expect(harness.service.confirm(owner, inReconciliation.id, 2)).rejects.toMatchObject({
      code: 'ORDER.PAYMENT_EXPIRED',
    });
    expect(harness.paymentCalls).toHaveLength(0);
  });

  it('rejects competing edits with 409 ORDER.VERSION_CONFLICT', async () => {
    const edited = makeOrderDetail({ status: 'pending', version: 2 });
    const harness = createHarness({ initialOrder: edited });

    await expect(harness.service.confirm(owner, edited.id, 1)).rejects.toMatchObject({
      code: 'ORDER.VERSION_CONFLICT',
    });
    expect(harness.confirmCalls).toHaveLength(0);
    expect(harness.paymentCalls).toHaveLength(0);
  });

  it('requires reviewing the bill when server prices changed before confirmation', async () => {
    const order = makeOrderDetail();
    const harness = createHarness({
      initialOrder: order,
      quotedConcessions: [{ ...order.concessions[0]!, unitAmount: 45_000 }],
    });

    await expect(harness.service.confirm(owner, order.id, 1)).rejects.toMatchObject({
      code: 'ORDER.PRICE_CHANGED',
    });
    expect(harness.getStored().status).toBe('pending');
    expect(harness.paymentCalls).toHaveLength(0);
  });

  it('rejects 0 VND orders and orders exceeding 10,000,000 VND before changing status', async () => {
    const zeroOrder = makeOrderDetail({
      totalAmount: 0,
      seats: [
        {
          seatId: '0195f1b2-0000-7000-8000-000000000030',
          layoutId: '0195f1b2-0000-7000-8000-000000000023',
          seatLabel: 'A1',
          seatTypeCode: 'COUPLE',
          maxOccupancy: 2,
          unitAmount: 0,
        },
      ],
      concessions: [],
    });
    const zeroHarness = createHarness({ initialOrder: zeroOrder });
    await expect(zeroHarness.service.confirm(owner, zeroOrder.id, 1)).rejects.toMatchObject({
      code: 'ORDER.INVALID_TOTAL',
    });
    expect(zeroHarness.getStored().status).toBe('pending');

    const hugeOrder = makeOrderDetail({
      totalAmount: MAX_ORDER_TOTAL_VND + 1,
      seats: [
        {
          seatId: '0195f1b2-0000-7000-8000-000000000030',
          layoutId: '0195f1b2-0000-7000-8000-000000000023',
          seatLabel: 'A1',
          seatTypeCode: 'COUPLE',
          maxOccupancy: 2,
          unitAmount: MAX_ORDER_TOTAL_VND + 1,
        },
      ],
      concessions: [],
    });
    const hugeHarness = createHarness({ initialOrder: hugeOrder });
    await expect(hugeHarness.service.confirm(owner, hugeOrder.id, 1)).rejects.toMatchObject({
      code: 'ORDER.INVALID_TOTAL',
    });
    expect(hugeHarness.getStored().status).toBe('pending');
  });

  it('returns 404 ORDER.NOT_FOUND for missing owner or another owner (IDOR)', async () => {
    const harness = createHarness();
    const orderId = harness.getStored().id;

    await expect(harness.service.confirm(undefined, orderId, 1)).rejects.toBeInstanceOf(
      OrderNotFoundException,
    );
    await expect(
      harness.service.confirm(
        { userId: '0195f1b2-0000-7000-8000-000000000099', guestSessionHash: null },
        orderId,
        1,
      ),
    ).rejects.toBeInstanceOf(OrderNotFoundException);
  });

  it('maps unpublished screenings to 422 ORDER.SALES_CLOSED and upstream payment conflicts to 409', async () => {
    const unpublishedHarness = createHarness();
    vi.mocked(unpublishedHarness.selection.lockScreening).mockRejectedValueOnce(
      new ShowtimeException('SHOWTIME.NOT_FOUND', 'Screening not found'),
    );
    await expect(
      unpublishedHarness.service.confirm(owner, unpublishedHarness.getStored().id, 1),
    ).rejects.toMatchObject({ code: 'ORDER.SALES_CLOSED' });

    const upstreamExpiredHarness = createHarness();
    upstreamExpiredHarness.createLink.mockResolvedValueOnce({ status: 'expired' });
    await expect(
      upstreamExpiredHarness.service.confirm(owner, upstreamExpiredHarness.getStored().id, 1),
    ).rejects.toMatchObject({ code: 'ORDER.PAYMENT_EXPIRED' });
  });

  it('keeps the committed payment window on an upstream amount conflict', async () => {
    const h = createHarness();
    h.createLink.mockResolvedValueOnce({ status: 'amount_mismatch' });
    await expect(h.service.confirm(owner, h.getStored().id, 1)).rejects.toMatchObject({
      code: 'ORDER.INVALID_STATUS',
    });
    const saved = h.getStored();
    expect(saved.status).toBe('pending_payment');
    const result = await h.service.confirm(owner, saved.id, 1);
    expect(result.paymentExpiresAt).toEqual(saved.paymentExpiresAt);
    expect(h.confirmCalls).toHaveLength(1);
  });
});
