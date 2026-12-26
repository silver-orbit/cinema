import type { ChatShowtime } from '@repo/contracts';

type SaleState = 'upcoming' | 'open' | 'closed';

/** Saved answers keep old screenings, so the state comes from the times and not from a saved flag. */
export function saleState({ salesOpenAt, orderCreationDeadline }: ChatShowtime): SaleState {
  const now = Date.now();
  const canStillOrder = now < Date.parse(orderCreationDeadline);
  if (!canStillOrder) return 'closed';
  return salesOpenAt && Date.parse(salesOpenAt) <= now ? 'open' : 'upcoming';
}
