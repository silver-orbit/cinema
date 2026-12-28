import type { Showtime } from '@/modules/showtimes';
import type { OrderDetail } from '../model/orders.model';

/** Concessions are handed over once a customer can no longer cancel for a refund. */
export const COLLECTION_OPENS_HOURS = 24;

export type CollectionBlock = 'not_paid' | 'collected' | 'no_concessions' | 'outside_window';

/**
 * Why the concessions cannot be handed over now, or null when they can. Exactly 24 hours before
 * the start the order can still be cancelled, so the window opens right after that moment.
 */
export function collectionBlock(
  order: Pick<OrderDetail, 'status' | 'concessions' | 'concessionsCollectedAt'>,
  screening: Pick<Showtime, 'startAt' | 'endAt'>,
  now: Date,
): CollectionBlock | null {
  if (order.status !== 'paid') return 'not_paid';
  if (order.concessionsCollectedAt) return 'collected';
  if (!order.concessions.length) return 'no_concessions';
  const opensAfter = screening.startAt.getTime() - COLLECTION_OPENS_HOURS * 3_600_000;
  if (now.getTime() <= opensAfter || now >= screening.endAt) return 'outside_window';
  return null;
}
