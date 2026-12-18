import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { resolveOwner } from '@/modules/orders/http/checkout.controller';
import type { OrderDetail } from '@/modules/orders/model/orders.model';
import { CheckoutService } from '@/modules/orders/services/checkout.service';
import { newGuestSession } from '@/modules/orders/services/order-identity';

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
  const findCheckout = vi.fn().mockResolvedValue(order && { order, now });
  return { checkout: new CheckoutService({ findCheckout }), findCheckout };
}

describe('CheckoutService.get', () => {
  it('returns 404 ORDER.NOT_FOUND without an owner and never reads', async () => {
    const { checkout, findCheckout } = service(detail(), EXPIRES);
    await expect(checkout.get('id', undefined)).rejects.toMatchObject({ code: 'ORDER.NOT_FOUND' });
    expect(findCheckout).not.toHaveBeenCalled();
  });

  it('returns the same 404 when the owner has no such order', async () => {
    const { checkout, findCheckout } = service(undefined, EXPIRES);
    await expect(checkout.get('id', owner)).rejects.toMatchObject({
      code: 'ORDER.NOT_FOUND',
      message: 'Order not found',
    });
    expect(findCheckout).toHaveBeenCalledWith('id', owner);
  });

  it('builds the bill from the saved lines without contact or session data', async () => {
    const { checkout } = service(detail(), new Date(EXPIRES.getTime() - 60_000));
    const bill = await checkout.get('id', owner);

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
      resolveOwner({ userId: 'u1', sessionId: 's1', role: 'customer' } as never, {
        guest_session: token,
      }),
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
