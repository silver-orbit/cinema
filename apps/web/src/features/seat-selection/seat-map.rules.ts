import type { ScreeningSeat } from '@/api/generated/model';
import { MAX_ORDER_SEATS, newOrphanSeats } from '@repo/contracts';
import { seatTypeClasses } from '@/features/room-layouts/layout-grid';

export { MAX_ORDER_SEATS };

export type SeatVisualState = 'selected' | 'own' | 'held' | 'sold' | 'unavailable' | 'available';

const STATE_CLASSES: Record<Exclude<SeatVisualState, 'available'>, string> = {
  selected:
    'bg-seat-selected text-seat-selected-foreground border-seat-selected font-bold ring-1 ring-seat-selected shadow-[0_0_6px_rgba(232,213,116,0.28)]',
  own: 'bg-seat-own border-2 border-seat-own-border text-primary font-semibold',
  held: 'bg-seat-held border-dashed border-seat-held-border text-faint-foreground',
  sold: 'bg-seat-sold border-seat-sold-border text-faint-foreground line-through opacity-65',
  unavailable:
    'bg-seat-unavailable border-dotted border-seat-unavailable-border text-faint-foreground opacity-45',
};

export function seatStateClasses(state: SeatVisualState, seatTypeCode: string): string {
  return state === 'available' ? seatTypeClasses(seatTypeCode) : STATE_CLASSES[state];
}

export function seatState(
  seat: SeatMapSeat,
  selected: ReadonlySet<string>,
  ownSeatIds: ReadonlySet<string>,
  prices: PriceMap,
): SeatVisualState {
  if (seat.availability === 'unavailable' || !prices.has(seat.seatTypeCode)) return 'unavailable';
  if (seat.availability === 'sold') return 'sold';
  if (ownSeatIds.has(seat.id)) return selected.has(seat.id) ? 'own' : 'available';
  if (selected.has(seat.id)) return 'selected';
  if (seat.availability === 'held') return 'held';
  return 'available';
}

export type SeatMapSeat = Pick<
  ScreeningSeat,
  | 'id'
  | 'x'
  | 'y'
  | 'width'
  | 'maxOccupancy'
  | 'seatTypeCode'
  | 'seatCode'
  | 'rowLabel'
  | 'availability'
>;

export type PriceMap = ReadonlyMap<string, number>;

export function buildPriceMap(
  prices: { seatTypeCode: string; amount: number }[] | undefined,
): PriceMap {
  return new Map((prices ?? []).map((p) => [p.seatTypeCode, p.amount]));
}

/** Seats a customer may click: available (or their own held seat) with a price. */
export function isSelectable(
  seat: SeatMapSeat,
  prices: PriceMap,
  ownSeatIds: ReadonlySet<string>,
  readOnly: boolean,
): boolean {
  if (readOnly) return false;
  if (!prices.has(seat.seatTypeCode)) return false;
  if (seat.availability === 'unavailable' || seat.availability === 'sold') return false;
  return seat.availability === 'available' || ownSeatIds.has(seat.id);
}

/** Applies rule 1 against the latest inventory; silently drops lost/unselectable ids. */
export function effectiveSelection(
  selection: ReadonlySet<string>,
  seats: SeatMapSeat[],
  prices: PriceMap,
  ownSeatIds: ReadonlySet<string>,
): Set<string> {
  const byId = new Map(seats.map((s) => [s.id, s]));
  const out = new Set<string>();
  for (const id of selection) {
    const seat = byId.get(id);
    if (seat && isSelectable(seat, prices, ownSeatIds, false)) out.add(id);
  }
  return out;
}

export function seatPrice(seat: SeatMapSeat, prices: PriceMap): number | undefined {
  return prices.get(seat.seatTypeCode);
}

export function estimateTotal(
  selection: ReadonlySet<string>,
  seats: SeatMapSeat[],
  prices: PriceMap,
): number {
  const byId = new Map(seats.map((s) => [s.id, s]));
  let total = 0;
  for (const id of selection) {
    const seat = byId.get(id);
    if (seat) total += prices.get(seat.seatTypeCode) ?? 0;
  }
  return total;
}

function isOccupied(
  seat: SeatMapSeat,
  selected: ReadonlySet<string>,
  ownSeatIds: ReadonlySet<string>,
): boolean {
  if (selected.has(seat.id)) return true;
  if (seat.availability === 'sold') return true;
  if (seat.availability === 'held' && !ownSeatIds.has(seat.id)) return true;
  return false;
}

/**
 * Orphan violations introduced by the current selection: seats orphaned only
 * AFTER selecting. Gaps already present BEFORE are never penalised: in edit
 * mode the order's own seats count as occupied in the baseline, so releasing
 * them can flag an orphan that keeping them never would.
 */
export function orphanViolations(
  seats: SeatMapSeat[],
  prices: PriceMap,
  selected: ReadonlySet<string>,
  ownSeatIds: ReadonlySet<string>,
): Set<string> {
  const usable = seats.filter(
    (seat) => seat.availability !== 'unavailable' && prices.has(seat.seatTypeCode),
  );
  const occupied = (chosen: ReadonlySet<string>) =>
    new Set(usable.filter((seat) => isOccupied(seat, chosen, ownSeatIds)).map((seat) => seat.id));
  return new Set(newOrphanSeats(usable, occupied(ownSeatIds), occupied(selected)));
}
