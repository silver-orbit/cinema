import type { CancellationBlock } from '@repo/contracts';

const HOUR = 3_600_000;

/**
 * Refund tiers, from the most notice to the least. Add a row to refund a different share
 * closer to the screening. Saved refunds keep the amount they were created with.
 */
export const CANCELLATION_TIERS: readonly { hours: number; percent: number }[] = [
  { hours: 24, percent: 80 },
];

export type RefundQuote = { deadline: Date; percent: number; amount: number };

/** The tier that applies at `now`. Exactly `hours` before the screening still counts. */
export function refundQuote(
  { startAt, totalAmount }: { startAt: Date; totalAmount: number },
  now: Date,
  tiers = CANCELLATION_TIERS,
): RefundQuote | null {
  for (const { hours, percent } of tiers) {
    const deadline = new Date(startAt.getTime() - hours * HOUR);
    const amount = Math.floor((totalAmount * percent) / 100);
    if (now <= deadline && amount > 0) return { deadline, percent, amount };
  }
  return null;
}

/** Shown on the bill before payment. */
export function cancellationPolicy(order: { startAt: Date; totalAmount: number }, now: Date) {
  const quote = refundQuote(order, now);
  return {
    refundable: quote !== null,
    deadline: quote?.deadline ?? null,
    refundPercent: quote?.percent ?? null,
    refundAmount: quote?.amount ?? null,
  };
}

export type CancellationFacts = {
  paid: boolean;
  startAt: Date;
  totalAmount: number;
  concessionsCollected: boolean;
  ticketCheckedIn: boolean;
};
export type CancellationDecision =
  ({ allowed: true; reason: null } & RefundQuote) | { allowed: false; reason: CancellationBlock };

export function decideCancellation(facts: CancellationFacts, now: Date): CancellationDecision {
  if (!facts.paid) return { allowed: false, reason: 'not_paid' };
  if (facts.concessionsCollected) return { allowed: false, reason: 'concessions_collected' };
  if (facts.ticketCheckedIn) return { allowed: false, reason: 'ticket_checked_in' };
  const quote = refundQuote(facts, now);
  if (!quote) {
    const deadline = lastCancellationDeadline(facts.startAt);
    const inTime = deadline !== null && now <= deadline;
    return { allowed: false, reason: inTime ? 'amount_too_small' : 'deadline_passed' };
  }
  return { allowed: true, reason: null, ...quote };
}

/** The last moment any refund is possible, so the UI can explain a refusal. */
export function lastCancellationDeadline(startAt: Date, tiers = CANCELLATION_TIERS) {
  if (!tiers.length) return null;
  return new Date(startAt.getTime() - Math.min(...tiers.map((tier) => tier.hours)) * HOUR);
}
