import { orderTotal } from '@/modules/orders/model/order-total';
import { priceBill } from '@/modules/orders/services/bill.policy';
import {
  guestOwner,
  newGuestSession,
  orderRequestHash,
} from '@/modules/orders/services/order-identity';
import {
  billDeadline,
  effectiveStatus,
  paymentWindow,
} from '@/modules/orders/services/order.policy';
import { createOrderSchema, editOrderSchema } from '@repo/contracts';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';

const now = new Date('2026-12-20T03:00Z');
const later = (minutes: number) => new Date(now.getTime() + minutes * 60000);
const bill = {
  timingPolicy: 'legacy',
  status: 'pending',
  expiresAt: later(4),
  totalAmount: 75000,
} as const;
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

it('limits new bookings and preserves legacy payment deadlines', () => {
  expect(billDeadline(now, later(60))).toEqual(later(3));
  expect(billDeadline(now, later(10))).toBeNull();
  expect(paymentWindow(bill, later(3), later(6))?.paymentExpiresAt).toEqual(later(6));
});
it('reserves only the final minute for reconciliation', () => {
  expect(paymentWindow(bill, later(3), later(60))).toEqual({
    confirmedAt: later(3),
    paymentExpiresAt: later(8),
    expiresAt: later(9),
  });
});
it('does not restart payment or confirm a free or expired bill', () => {
  expect(paymentWindow({ ...bill, status: 'pending_payment' }, now, later(60))).toBeNull();
  expect(paymentWindow({ ...bill, totalAmount: 0 }, now, later(60))).toBeNull();
  expect(paymentWindow(bill, later(4), later(60))).toBeNull();
});
it('expires at the exact boundary and never expires paid orders', () => {
  expect(effectiveStatus(bill, later(5))).toBe('expired');
  expect(effectiveStatus({ ...bill, status: 'paid' }, later(30))).toBe('paid');
});
it('admits eight seats, twenty portions and the inclusive amount ceiling', () => {
  const seats = Array.from({ length: 8 }, () => ({
    ...seat,
    seatId: randomUUID(),
    unitAmount: 1_000_000,
  }));
  const concessions = [
    { concessionId: randomUUID(), concessionName: 'Water', quantity: 20, unitAmount: 100_000 },
  ];
  expect(orderTotal({ seats, concessions })).toBe(10_000_000);
  expect(() => orderTotal({ seats: [...seats, seat], concessions })).toThrow(RangeError);
  expect(() => orderTotal({ seats, concessions: [{ ...concessions[0]!, quantity: 21 }] })).toThrow(
    RangeError,
  );
});

it.each([-1, 0, 1])('checks the exact review boundary with offset %i ms', (offset) => {
  const at = new Date(bill.expiresAt.getTime() + offset);
  const window = paymentWindow(bill, at, later(60));
  if (offset < 0) expect(window?.expiresAt.getTime()).toBe(later(10).getTime() - 1);
  else expect(window).toBeNull();
  expect(billDeadline(at, later(14))).toEqual(offset < 0 ? new Date(at.getTime() + 180_000) : null);
});

it('charges once per seat and checks the order limit before persisting', () => {
  expect(orderTotal({ seats: [seat], concessions: [] })).toBe(150000);
  expect(() =>
    orderTotal({
      seats: [seat],
      concessions: [
        { concessionId: 'id', concessionName: 'Cola', quantity: 1, unitAmount: 9_850_001 },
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
it('ignores concession order but includes quantities and contact details in the retry key', () => {
  const concessions = [1, 2].map((quantity) => ({ concessionId: randomUUID(), quantity }));
  const request = { ...input, concessions };
  const hash = orderRequestHash(request);
  expect(orderRequestHash({ ...request, concessions: [...concessions].reverse() })).toBe(hash);
  expect(
    orderRequestHash({
      ...request,
      concessions: [{ ...concessions[0]!, quantity: 3 }, concessions[1]!],
    }),
  ).not.toBe(hash);
  for (const change of [{ name: 'Another guest' }, { email: 'other@example.com' }]) {
    expect(orderRequestHash({ ...request, contact: { ...input.contact, ...change } })).not.toBe(
      hash,
    );
  }
});

it('keeps only a stable session digest for guest ownership', () => {
  const token = newGuestSession();
  expect(guestOwner(token).guestSessionHash).toMatch(/^[a-f0-9]{64}$/);
  expect(guestOwner(token)).toEqual(guestOwner(token));
  expect(guestOwner(token)).not.toEqual(guestOwner(newGuestSession()));
  expect(() => guestOwner('')).toThrow();
});

it('cannot start a bill at or after sales close', () => {
  expect(billDeadline(now, now)).toBeNull();
  expect(billDeadline(now, later(-1))).toBeNull();
});

it('normalizes contact email before hashing a retry', () => {
  const contact = { ...input.contact, email: '  Guest@Example.COM  ' };
  const parsed = createOrderSchema.parse({ ...input, contact });
  expect(parsed.contact.email).toBe(input.contact.email);
  expect(orderRequestHash(parsed)).toBe(orderRequestHash(input));
  expect(
    editOrderSchema.parse({ version: 1, seatIds: input.seatIds, concessions: [], contact }).contact,
  ).toEqual(input.contact);
});

it.each([[20], [10, 10], [1, 19], [], [7, 6, 7]].map((quantities) => ({ quantities })))(
  'accepts up to 20 portions for one seat ($quantities)',
  ({ quantities }) => {
    const concessions = quantities.map((quantity) => ({ concessionId: randomUUID(), quantity }));
    const selection = { seatIds: [seat.seatId], concessions };
    expect(createOrderSchema.safeParse({ ...input, ...selection }).success).toBe(true);
    expect(editOrderSchema.safeParse({ version: 1, ...selection }).success).toBe(true);
  },
);
it('rejects more than 20 portions across different products on create, edit and write', () => {
  for (const quantities of [[21], [10, 11], Array(21).fill(1) as number[]]) {
    const concessions = quantities.map((quantity) => ({ concessionId: randomUUID(), quantity }));
    expect(createOrderSchema.safeParse({ ...input, concessions }).success).toBe(false);
    expect(
      editOrderSchema.safeParse({ version: 1, seatIds: input.seatIds, concessions }).success,
    ).toBe(false);
    expect(() =>
      orderTotal({
        seats: [seat],
        concessions: concessions.map((row) => ({ ...row, concessionName: 'Cola', unitAmount: 1 })),
      }),
    ).toThrow(RangeError);
  }
});

it('prepares one priced bill from quoted lines without taking a supplied total', () => {
  const lines = {
    seats: [seat],
    concessions: [
      { concessionId: randomUUID(), concessionName: 'Water', unitAmount: 10000, quantity: 2 },
    ],
    totalAmount: 1,
  };
  expect(priceBill(lines)).toEqual({ ...lines, totalAmount: 170000 });
  expect(() => priceBill({ ...lines, seats: [{ ...seat, unitAmount: -1 }] })).toThrow(
    expect.objectContaining({ code: 'ORDER.INVALID_TOTAL' }),
  );
});

it.each([-1, 0, 1])(
  'uses a three minute bill and a seven minute hold at offset %i ms',
  (offset) => {
    const expiresAt = billDeadline(now, later(60))!;
    const at = new Date(expiresAt.getTime() + offset);
    const result = paymentWindow({ ...bill, timingPolicy: 'standard', expiresAt }, at, later(60));
    if (offset >= 0) expect(result).toBeNull();
    else
      expect(result).toEqual({
        confirmedAt: at,
        paymentExpiresAt: new Date(later(8).getTime() - 1),
        expiresAt: new Date(later(10).getTime() - 1),
      });
  },
);
