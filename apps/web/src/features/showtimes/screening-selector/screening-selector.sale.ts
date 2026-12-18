import type { ShowtimePublic } from '@/api/generated/model';

export type SaleState = 'on-sale' | 'opens-later' | 'opening' | 'closed';

/**
 * Display state of a showtime's sale window. `fetchedAt` is the query's
 * dataUpdatedAt: once the open boundary passes without a confirming refetch
 * the state is 'opening' — never bookable on stale data alone.
 */
export function saleState(s: ShowtimePublic, now: number, fetchedAt: number): SaleState {
  const openAt = s.salesOpenAt ? Date.parse(s.salesOpenAt) : null;
  const closeAt = Date.parse(s.salesCloseAt);
  if (s.isOnSale && now < closeAt) return 'on-sale';
  if (!s.isOnSale && openAt !== null && now < openAt) return 'opens-later';
  if (!s.isOnSale && openAt !== null && openAt <= now && now < closeAt && fetchedAt < openAt) {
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
      if (openAt > now) track(openAt);
    }
    if (s.isOnSale) {
      const closeAt = Date.parse(s.salesCloseAt);
      if (closeAt > now) track(closeAt);
    }
  }
  return next;
}
