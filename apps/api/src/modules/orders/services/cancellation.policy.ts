import type { CancellationBlock } from '@repo/contracts';
import type { CancellationTier, Order } from '../model/orders.model';

const HOUR = 3_600_000;

/** Tiers for new orders, most notice first. Each order keeps the tiers it was created with. */
export const CANCELLATION_TIERS: readonly CancellationTier[] = [{ hours: 24, percent: 80 }];

export type CancellationTerms = Pick<Order, 'startAt' | 'totalAmount' | 'cancellationTiers'>;
export type RefundQuote = { deadline: Date; percent: number; amount: number };

/** The tier that applies at `now`. Exactly `hours` before the screening still counts. */
export function refundQuote(
  { startAt, totalAmount, cancellationTiers }: CancellationTerms,
  now: Date,
): RefundQuote | null {
  for (const { hours, percent } of cancellationTiers) {
    const deadline = new Date(startAt.getTime() - hours * HOUR);
    const amount = Math.floor((totalAmount * percent) / 100);
    if (now <= deadline && amount > 0) return { deadline, percent, amount };
  }
  return null;
}

/** Shown on the bill before payment. */
export function cancellationPolicy(order: CancellationTerms, now: Date) {
  const quote = refundQuote(order, now);
  return {
    refundable: quote !== null,
    deadline: quote?.deadline ?? null,
    refundPercent: quote?.percent ?? null,
    refundAmount: quote?.amount ?? null,
  };
}

export type CancellationFacts = CancellationTerms & {
  paid: boolean;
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
    const deadline = lastCancellationDeadline(facts);
    const inTime = deadline !== null && now <= deadline;
    return { allowed: false, reason: inTime ? 'amount_too_small' : 'deadline_passed' };
  }
  return { allowed: true, reason: null, ...quote };
}

/** Shown on a finished order. Only for display: cancelling decides again under lock. */
export function cancellationStatus(facts: CancellationFacts, now: Date) {
  const decision = decideCancellation(facts, now);
  return {
    allowed: decision.allowed,
    reason: decision.reason,
    deadline: decision.allowed ? decision.deadline : lastCancellationDeadline(facts),
    refundPercent: decision.allowed ? decision.percent : null,
    refundAmount: decision.allowed ? decision.amount : null,
  };
}

/** The last moment any refund is possible, so the UI can explain a refusal. */
export function lastCancellationDeadline({
  startAt,
  cancellationTiers,
}: Pick<CancellationTerms, 'startAt' | 'cancellationTiers'>) {
  if (!cancellationTiers.length) return null;
  return new Date(startAt.getTime() - Math.min(...cancellationTiers.map((t) => t.hours)) * HOUR);
}
