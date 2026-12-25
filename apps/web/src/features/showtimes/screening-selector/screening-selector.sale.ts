import type { ShowtimePublic } from '@/api/generated/model';

export type SaleState = 'on-sale' | 'opens-later' | 'opening' | 'closed';

/**
 * Both timestamps use server time. Once the open boundary passes without a confirming refetch
 * the state is 'opening', which is never bookable on stale data alone.
 */
export function saleState(s: ShowtimePublic, now: number, fetchedAt: number): SaleState {
  const openAt = s.salesOpenAt ? Date.parse(s.salesOpenAt) : null;
  const closeAt = Date.parse(s.orderCreationDeadline);
  if (now >= closeAt || (openAt !== null && openAt >= closeAt)) return 'closed';
  if (s.isOnSale) return 'on-sale';
  if (openAt !== null && now < openAt) return 'opens-later';
  if (openAt !== null && fetchedAt < openAt) {
    return 'opening';
  }
  return 'closed';
}

/** Earliest upcoming open/close boundary across items, for scheduling a refetch. */
export function nextSaleBoundary(items: ShowtimePublic[], now: number): number | undefined {
  let next: number | undefined;
  const track = (t: number) => {
    if (next === undefined || t < next) next = t;
  };
  for (const s of items) {
    if (!s.isOnSale && s.salesOpenAt) {
      const openAt = Date.parse(s.salesOpenAt);
      if (openAt > now && openAt < Date.parse(s.orderCreationDeadline)) track(openAt);
    }
    if (s.isOnSale) {
      const closeAt = Date.parse(s.orderCreationDeadline);
      if (closeAt > now) track(closeAt);
    }
  }
  return next;
}
