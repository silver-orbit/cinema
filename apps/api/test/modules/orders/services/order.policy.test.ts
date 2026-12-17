import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { createOrderSchema, editOrderSchema } from '@repo/contracts';
import { orderTotal } from '@/modules/orders/model/order-total';
import {
  billDeadline,
  effectiveStatus,
  paymentWindow,
} from '@/modules/orders/services/order.policy';
import {
  guestOwner,
  newGuestSession,
  orderRequestHash,
} from '@/modules/orders/services/order-identity';

const now = new Date('2026-12-20T03:00Z');
const later = (minutes: number) => new Date(now.getTime() + minutes * 60000);
const bill = { status: 'pending', expiresAt: later(5), totalAmount: 75000 } as const;
const input = {
  showtimeId: randomUUID(),
  seatIds: [randomUUID(), randomUUID()],
  concessions: [],
  contact: { name: 'Guest', email: 'guest@example.com' },
};
const seat = {
  seatId: randomUUID(),
  layoutId: randomUUID(),
  seatTypeCode: 'COUPLE',
  seatLabel: 'A1',
  maxOccupancy: 2,
  unitAmount: 150000,
};

it('caps the bill and payment link at sales close', () => {
  expect(billDeadline(now, later(60))).toEqual(later(5));
  expect(billDeadline(now, later(2))).toEqual(later(2));
  expect(paymentWindow(bill, later(4), later(6))?.paymentExpiresAt).toEqual(later(6));
});
it('reserves only the final minute for reconciliation', () => {
  expect(paymentWindow(bill, later(4), later(60))).toEqual({
    confirmedAt: later(4),
    paymentExpiresAt: later(9),
    expiresAt: later(10),
  });
});
it('does not restart payment or confirm a free or expired bill', () => {
  expect(paymentWindow({ ...bill, status: 'pending_payment' }, now, later(60))).toBeNull();
  expect(paymentWindow({ ...bill, totalAmount: 0 }, now, later(60))).toBeNull();
  expect(paymentWindow(bill, later(5), later(60))).toBeNull();
});
it('expires at the exact boundary and never expires paid orders', () => {
  expect(effectiveStatus(bill, later(5))).toBe('expired');
  expect(effectiveStatus({ ...bill, status: 'paid' }, later(30))).toBe('paid');
});
it('charges once per seat and checks the database limit before persisting', () => {
  expect(orderTotal({ seats: [seat], concessions: [] })).toBe(150000);
  expect(() =>
    orderTotal({
      seats: [seat],
      concessions: [
        { concessionId: 'id', concessionName: 'Cola', quantity: 2, unitAmount: 2000000000 },
      ],
    }),
  ).toThrow(RangeError);
});
it('rejects invalid selections, contact and client-supplied identity or prices', () => {
  for (const patch of [
    { seatIds: [] },
    { seatIds: [seat.seatId, seat.seatId] },
    { seatIds: Array.from({ length: 9 }, () => randomUUID()) },
    { contact: { ...input.contact, name: 'A\0B' } },
    { totalAmount: 0 },
    { userId: randomUUID() },
  ]) {
    expect(createOrderSchema.safeParse({ ...input, ...patch }).success).toBe(false);
  }
});
it('allows edits after refresh without retransmitting private contact data', () => {
  expect(
    editOrderSchema.safeParse({ version: 1, seatIds: input.seatIds, concessions: [] }).success,
  ).toBe(true);
});
it('normalizes seat order for retries but distinguishes a different request', () => {
  const hash = orderRequestHash(input);
  expect(orderRequestHash({ ...input, seatIds: [...input.seatIds].reverse() })).toBe(hash);
  expect(orderRequestHash({ ...input, showtimeId: randomUUID() })).not.toBe(hash);
});
it('keeps only a stable session digest for guest ownership', () => {
  const token = newGuestSession();
  expect(guestOwner(token).guestSessionHash).toMatch(/^[a-f0-9]{64}$/);
  expect(guestOwner(token)).toEqual(guestOwner(token));
  expect(guestOwner(token)).not.toEqual(guestOwner(newGuestSession()));
  expect(() => guestOwner('')).toThrow();
});
