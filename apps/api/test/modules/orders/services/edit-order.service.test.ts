import type { Order, OrderDetail, OrderOwner } from '@/modules/orders/model/orders.model';
import type { OrdersRepository } from '@/modules/orders/model/orders.repository';
import { OrderException, OrderNotFoundException } from '@/modules/orders/orders.errors';
import { EditOrderService } from '@/modules/orders/services/edit-order.service';
import type { OrderSelectionService } from '@/modules/orders/services/order-selection.service';
import type { OrderPayments, OrderScreenings } from '@/modules/orders/services/orders.ports';
import type { Db } from '@repo/backend/database';
import type { PaymentCancelOutcome } from '@repo/backend';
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

function makeOrderDetail(
  overrides: Partial<Omit<OrderDetail, 'userId' | 'guestSessionHash'>> = {},
): OrderDetail {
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
    status: 'pending_payment',
    version: 2,
    totalAmount: 210_000,
    idempotencyKey: randomUUID(),
    requestHash: 'hash-1',
    expiresAt: minutesFromNow(6),
    timingPolicy: 'legacy',
    confirmedAt: minutesFromNow(-1),
    paymentExpiresAt: minutesFromNow(5),
    paidAt: null,
    cancelledAt: null,
    createdAt: minutesFromNow(-2),
    updatedAt: minutesFromNow(-1),
    cinemaId: '0195f1b2-0000-7000-8000-000000000021',
    cancellationTiers: [{ hours: 24, percent: 80 }],
    concessionsCollectedAt: null,
    concessionsCollectedBy: null,
    seats: [
      {
        seatId: '0195f1b2-0000-7000-8000-000000000030',
        layoutId: '0195f1b2-0000-7000-8000-000000000023',
        seatLabel: 'A1',
        seatTypeCode: 'COUPLE',
        maxOccupancy: 2,
        unitAmount: 150_000,
      },
    ],
    concessions: [],
    ...overrides,
  };
}

function createCancelHarness(options?: {
  initialOrder?: OrderDetail;
  onPaymentCancel?: (state: {
    inTransaction: boolean;
    mutateOrder: (patch: Pick<Partial<OrderDetail>, 'status' | 'version'>) => void;
  }) => Promise<PaymentCancelOutcome>;
}) {
  const trx = {} as Knex.Transaction;
  let inTransaction = false;
  let stored = options?.initialOrder ?? makeOrderDetail();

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

  const orders = {
    now: vi.fn(async () => baseNow),
    findOwned: vi.fn(async (id: string, caller: OrderOwner) => {
      if (id !== stored.id || caller.userId !== stored.userId) return undefined;
      return stored;
    }),
    lockOwnedDetail: vi.fn(async (id: string, caller: OrderOwner) => {
      if (id !== stored.id || caller.userId !== stored.userId) return undefined;
      return stored;
    }),
    cancelUnpaid: vi.fn(async (current: Order) => {
      if (stored.status !== current.status || stored.version !== current.version) return 0;
      stored = { ...stored, status: 'cancelled', version: stored.version + 1 };
      return 1;
    }),
  };

  const screenings: OrderScreenings = {
    findById: vi.fn(),
    lockById: vi.fn(async () => undefined),
  };

  const cancelCalls: { orderId: string; requestId?: string; inTransaction: boolean }[] = [];
  const payments: OrderPayments = {
    createLink: vi.fn(),
    cancel: vi.fn(async (orderId: string, requestId?: string) => {
      cancelCalls.push({ orderId, requestId, inTransaction });
      if (options?.onPaymentCancel) {
        return options.onPaymentCancel({
          inTransaction,
          mutateOrder: (patch) => {
            stored = { ...stored, ...patch };
          },
        });
      }
      return 'cancelled';
    }),
  };

  const service = new EditOrderService(
    db,
    transactionRepo(trx, orders) as unknown as OrdersRepository,
    {} as OrderSelectionService,
    screenings,
    payments,
  );

  return { service, orders, screenings, payments, cancelCalls, getStored: () => stored };
}

describe('EditOrderService.cancel', () => {
  it('throws OrderNotFoundException when caller has no owner identity', async () => {
    const { service } = createCancelHarness();
    await expect(service.cancel(undefined, randomUUID(), 2)).rejects.toBeInstanceOf(
      OrderNotFoundException,
    );
  });

  it('calls payments.cancel outside DB transactions and cancels pending_payment when confirmed', async () => {
    const { service, orders, cancelCalls, getStored } = createCancelHarness();
    const orderId = getStored().id;

    await service.cancel(owner, orderId, 2, 'req-99');

    expect(cancelCalls).toEqual([{ orderId, requestId: 'req-99', inTransaction: false }]);
    expect(orders.cancelUnpaid).toHaveBeenCalledTimes(1);
    expect(getStored()).toMatchObject({ status: 'cancelled', version: 3 });

    // Repeating cancellation on an already cancelled order is a no-op without calling Payment.
    await service.cancel(owner, orderId, 2, 'req-100');
    expect(cancelCalls).toHaveLength(1);
  });

  it('throws 409 ORDER.ALREADY_PAID when Payment reports paid or when order settles mid-cancel', async () => {
    const paidFromGateway = createCancelHarness({
      onPaymentCancel: async () => 'paid',
    });
    await expect(
      paidFromGateway.service.cancel(owner, paidFromGateway.getStored().id, 2),
    ).rejects.toMatchObject({
      code: 'ORDER.ALREADY_PAID',
    } satisfies Partial<OrderException>);
    expect(paidFromGateway.orders.cancelUnpaid).not.toHaveBeenCalled();

    const settledMidFlight = createCancelHarness({
      onPaymentCancel: async ({ mutateOrder }) => {
        mutateOrder({ status: 'paid', version: 3 });
        return 'cancelled';
      },
    });
    await expect(
      settledMidFlight.service.cancel(owner, settledMidFlight.getStored().id, 2),
    ).rejects.toMatchObject({
      code: 'ORDER.ALREADY_PAID',
    } satisfies Partial<OrderException>);
    expect(settledMidFlight.orders.cancelUnpaid).not.toHaveBeenCalled();
    expect(settledMidFlight.getStored().status).toBe('paid');
  });

  it('throws 503 ORDER.CANCEL_UNCONFIRMED with retryAfterSeconds when Payment returns unknown', async () => {
    const { service, orders, getStored } = createCancelHarness({
      onPaymentCancel: async () => 'unknown',
    });

    await expect(service.cancel(owner, getStored().id, 2)).rejects.toMatchObject({
      code: 'ORDER.CANCEL_UNCONFIRMED',
      retryAfterSeconds: 5,
    } satisfies Partial<OrderException>);
    expect(orders.cancelUnpaid).not.toHaveBeenCalled();
    expect(getStored().status).toBe('pending_payment');
  });

  it('cancels a pending bill without contacting Payment', async () => {
    const { service, cancelCalls, getStored } = createCancelHarness({
      initialOrder: makeOrderDetail({ status: 'pending' }),
    });
    await service.cancel(owner, getStored().id, 2);
    expect(cancelCalls).toHaveLength(0);
    expect(getStored().status).toBe('cancelled');
  });

  it('rejects a stale version or an expired order before contacting Payment', async () => {
    const stale = createCancelHarness();
    await expect(stale.service.cancel(owner, stale.getStored().id, 1)).rejects.toMatchObject({
      code: 'ORDER.VERSION_CONFLICT',
    });
    const expired = createCancelHarness({
      initialOrder: makeOrderDetail({ expiresAt: minutesFromNow(-1) }),
    });
    await expect(expired.service.cancel(owner, expired.getStored().id, 2)).rejects.toMatchObject({
      code: 'ORDER.EXPIRED',
    });
    expect([...stale.cancelCalls, ...expired.cancelCalls]).toHaveLength(0);
  });
});
