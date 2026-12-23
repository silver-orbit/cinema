import { checkoutResponse, toCheckout } from '@/modules/orders/http/checkout.dto';
import { resolveOwner } from '@/modules/orders/http/order-session';
import type { OrderDetail } from '@/modules/orders/model/orders.model';
import type { OrdersRepository } from '@/modules/orders/model/orders.repository';
import { OrderTicketsService } from '@/modules/orders/services/order-tickets.service';
import { CheckoutService } from '@/modules/orders/services/checkout.service';
import { newGuestSession } from '@/modules/orders/services/order-identity';
import type { Db } from '@repo/backend/database';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

const EXPIRES = new Date('2026-12-20T03:05:00Z');

function detail(overrides: Partial<OrderDetail> = {}): OrderDetail {
  return {
    id: '4aade7a2-d45b-4a36-83df-f060bf1dbd5e',
    bookingCode: 'C8A3B4J5X2',
    showtimeId: 'fdb02719-bdc6-4855-b25c-71889da36724',
    userId: null,
    guestSessionHash: 'hash',
    contactName: 'Demo Guest',
    contactEmail: 'guest@example.com',
    cinemaName: 'Cinema',
    roomName: 'Room',
    movieTitle: 'Movie',
    startAt: new Date('2026-12-20T12:00:00Z'),
    status: 'pending',
    version: 1,
    totalAmount: 210000,
    idempotencyKey: 'b2c3d4e5-0000-4000-8000-000000000001',
    requestHash: 'request-hash',
    expiresAt: EXPIRES,
    confirmedAt: null,
    paymentExpiresAt: null,
    paidAt: null,
    cancelledAt: null,
    ticketsCollectedAt: null,
    ticketsCollectedBy: null,
    concessionsCollectedAt: null,
    concessionsCollectedBy: null,
    createdAt: new Date('2026-12-20T03:00:00Z'),
    updatedAt: new Date('2026-12-20T03:00:00Z'),
    seats: [
      {
        seatId: 'c4651616-c596-427b-8837-623f9a476002',
        layoutId: 'd0000000-0000-4000-8000-000000000001',
        seatLabel: 'A1',
        seatTypeCode: 'COUPLE',
        maxOccupancy: 2,
        unitAmount: 150000,
      },
    ],
    concessions: [
      {
        concessionId: 'a1a99e69-b99a-4ae6-a63e-71d08f93a60f',
        concessionName: 'Cola',
        quantity: 2,
        unitAmount: 30000,
      },
    ],
    ...overrides,
  } as OrderDetail;
}

const owner = { userId: null, guestSessionHash: 'hash' } as const;

function service(order: OrderDetail | undefined, now: Date) {
  const findOwned = vi.fn().mockResolvedValue(order);
  const trx = {};
  const transaction = vi.fn((work: (connection: object) => unknown) => work(trx));
  const db = { transaction } as unknown as Db;
  const bind = vi.fn(() => ({
    findOwned,
    now: async () => now,
    hasReleasedSeats: async () => false,
  }));
  const orders = {
    with: bind,
  } as unknown as OrdersRepository;
  return {
    checkout: new CheckoutService(
      db,
      orders,
      new OrderTicketsService(orders, {
        forOrder: async () => [],
        forOrders: async () => new Map(),
        issueForOrder: async () => [],
      }),
    ),
    findOwned,
    transaction,
    bind,
    trx,
  };
}

describe('CheckoutService.get', () => {
  it('reads the order and database time in a read-only repeatable snapshot', async () => {
    const { checkout, transaction, bind, trx } = service(detail(), EXPIRES);
    await checkout.get('id', owner);
    expect(transaction).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {
      isolationLevel: 'repeatable read',
      readOnly: true,
    });
    expect(bind).toHaveBeenCalledExactlyOnceWith(trx);
  });

  it('returns 404 ORDER.NOT_FOUND without an owner and never reads', async () => {
    const { checkout, findOwned } = service(detail(), EXPIRES);
    await expect(checkout.get('id', undefined)).rejects.toMatchObject({ code: 'ORDER.NOT_FOUND' });
    expect(findOwned).not.toHaveBeenCalled();
  });

  it('returns the same 404 when the owner has no such order', async () => {
    const { checkout, findOwned } = service(undefined, EXPIRES);
    await expect(checkout.get('id', owner)).rejects.toMatchObject({
      code: 'ORDER.NOT_FOUND',
      message: 'Order not found',
    });
    expect(findOwned).toHaveBeenCalledWith('id', owner);
  });

  it('builds the bill from the saved lines without contact or session data', async () => {
    const { checkout } = service(detail(), new Date(EXPIRES.getTime() - 60_000));
    const bill = toCheckout(await checkout.get('id', owner));

    expect(bill).toMatchObject({
      status: 'pending',
      totalAmount: 210000,
      items: [
        { kind: 'seat', label: 'A1', quantity: 1, unitAmount: 150000, lineAmount: 150000 },
        { kind: 'concession', label: 'Cola', quantity: 2, unitAmount: 30000, lineAmount: 60000 },
      ],
    });
    const text = JSON.stringify(bill);
    for (const secret of ['guest@example.com', 'Demo Guest', 'request-hash', 'hash"']) {
      expect(text).not.toContain(secret);
    }
  });

  it.each([
    ['pending', -1, 'pending'],
    ['pending', 0, 'expired'],
    ['pending_payment', -1, 'pending_payment'],
    ['pending_payment', 0, 'expired'],
    ['paid', 60_000, 'paid'],
    ['cancelled', 60_000, 'cancelled'],
  ] as const)(
    'reads %s at expiresAt%+ims as %s using the database clock',
    async (status, offset, expected) => {
      const { checkout } = service(detail({ status }), new Date(EXPIRES.getTime() + offset));
      await expect(checkout.get('id', owner)).resolves.toMatchObject({ status: expected });
    },
  );
});

describe('resolveOwner', () => {
  const token = newGuestSession();

  it('uses the signed-in account and ignores a guest cookie', () => {
    expect(
      resolveOwner(
        { userId: 'u1', sessionId: 's1', role: 'customer' },
        {
          guest_session: token,
        },
      ),
    ).toEqual({ userId: 'u1', guestSessionHash: null });
  });

  it('hashes the guest cookie and keeps the raw token out of the owner', () => {
    const resolved = resolveOwner(undefined, { guest_session: token });
    expect(resolved).toEqual({
      userId: null,
      guestSessionHash: createHash('sha256').update(token).digest('hex'),
    });
    expect(JSON.stringify(resolved)).not.toContain(token);
  });

  it('returns no owner without a session', () => {
    expect(resolveOwner(undefined, {})).toBeUndefined();
  });
});

it('returns the same checkout fields on read and edit for a valid bill', async () => {
  const { checkout } = service(detail(), new Date(EXPIRES.getTime() - 1));
  const bill = await checkout.get('id', owner);
  const read = checkoutResponse(bill, { validate: true });
  const edit = checkoutResponse(bill, { validate: false });
  expect(read.timestamp).toBe(new Date(EXPIRES.getTime() - 1).toISOString());
  expect(edit.timestamp).toBe(read.timestamp);
  expect(edit.data).toEqual(read.data);
  expect(edit.data).not.toHaveProperty('guestSessionHash');
  expect(edit.data).not.toHaveProperty('contactEmail');
});
