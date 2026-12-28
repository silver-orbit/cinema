import { CANCELLATION_TIERS } from '@repo/contracts';
import {
  cancellationPolicy,
  decideCancellation,
  lastCancellationDeadline,
  refundQuote,
} from '@/modules/orders/services/cancellation.policy';
import { describe, expect, it } from 'vitest';

const startAt = new Date('2026-12-26T13:00:00.000Z');
const deadline = new Date('2026-12-25T13:00:00.000Z');
const order = { startAt, totalAmount: 230_000, cancellationTiers: CANCELLATION_TIERS };
const after = (ms: number) => new Date(deadline.getTime() + ms);

describe('refundQuote', () => {
  it('refunds 80% up to exactly 24 hours before the screening', () => {
    expect(refundQuote(order, deadline)).toEqual({ deadline, percent: 80, amount: 184_000 });
    expect(refundQuote(order, after(1))).toBeNull();
    expect(refundQuote(order, after(1000))).toBeNull();
  });

  it('counts hours, not calendar days', () => {
    const late = { ...order, startAt: new Date('2026-12-26T16:30:00.000Z') };
    // 23:30 in Vietnam; the evening before is still inside the window until 23:30.
    expect(refundQuote(late, new Date('2026-12-25T16:29:59.000Z'))).not.toBeNull();
    expect(refundQuote(late, new Date('2026-12-25T16:30:01.000Z'))).toBeNull();
  });

  it('rounds down to a whole dong and never offers an empty refund', () => {
    expect(refundQuote({ ...order, totalAmount: 99_999 }, deadline)?.amount).toBe(79_999);
    expect(refundQuote({ ...order, totalAmount: 1 }, deadline)).toBeNull();
  });

  it('uses the first tier that still applies', () => {
    const cancellationTiers = [
      { hours: 24, percent: 100 },
      { hours: 12, percent: 80 },
    ];
    const tiered = { ...order, cancellationTiers };
    expect(refundQuote(tiered, deadline)?.percent).toBe(100);
    expect(refundQuote(tiered, after(1))).toMatchObject({ percent: 80, amount: 184_000 });
    expect(refundQuote(tiered, after(12 * 3_600_000 + 1))).toBeNull();
    expect(lastCancellationDeadline(tiered)).toEqual(after(12 * 3_600_000));
  });

  it('keeps the terms saved on the order when the policy changes', () => {
    const saved = { ...order, cancellationTiers: [{ hours: 48, percent: 50 }] };
    const twoDaysBefore = new Date('2026-12-24T13:00:00.000Z');
    expect(refundQuote(saved, twoDaysBefore)).toEqual({
      deadline: twoDaysBefore,
      percent: 50,
      amount: 115_000,
    });
    expect(refundQuote(saved, deadline)).toBeNull();
    expect(lastCancellationDeadline(saved)).toEqual(twoDaysBefore);
  });
});

it('tells the customer on the bill whether the ticket can be cancelled', () => {
  expect(cancellationPolicy(order, deadline)).toEqual({
    refundable: true,
    deadline,
    refundPercent: 80,
    refundAmount: 184_000,
  });
  expect(cancellationPolicy(order, after(1))).toEqual({
    refundable: false,
    deadline: null,
    refundPercent: null,
    refundAmount: null,
  });
});

it.each([
  [{ paid: false }, 'not_paid'],
  [{ concessionsCollected: true }, 'concessions_collected'],
  [{ ticketCheckedIn: true }, 'ticket_checked_in'],
] as const)('blocks %j with %s', (facts, reason) => {
  const base = { ...order, paid: true, concessionsCollected: false, ticketCheckedIn: false };
  expect(decideCancellation(base, deadline).allowed).toBe(true);
  expect(decideCancellation({ ...base, ...facts }, deadline)).toEqual({ allowed: false, reason });
  expect(decideCancellation(base, after(1))).toEqual({ allowed: false, reason: 'deadline_passed' });
});

it('does not blame the deadline when there is nothing to refund', () => {
  const tiny = { ...order, totalAmount: 1, paid: true };
  const facts = { ...tiny, concessionsCollected: false, ticketCheckedIn: false };
  expect(decideCancellation(facts, deadline)).toEqual({
    allowed: false,
    reason: 'amount_too_small',
  });
  expect(decideCancellation(facts, after(1)).reason).toBe('deadline_passed');
});
