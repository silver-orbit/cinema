import { beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_ORDER_SEATS,
  buildPriceMap,
  effectiveSelection,
  estimateTotal,
  isSelectable,
  orphanViolations,
  rowSegments,
  seatState,
  type SeatMapSeat,
} from '@/features/seat-selection/seat-map.rules';

let n = 0;
function seat(x: number, overrides: Partial<SeatMapSeat> = {}): SeatMapSeat {
  n += 1;
  return {
    id: `s${n}`,
    x,
    y: 0,
    width: 1,
    maxOccupancy: 1,
    seatTypeCode: 'STANDARD',
    seatCode: `A${n}`,
    rowLabel: 'A',
    availability: 'available',
    ...overrides,
  };
}

const PRICES = buildPriceMap([
  { seatTypeCode: 'STANDARD', amount: 90000 },
  { seatTypeCode: 'COUPLE', amount: 200000 },
]);
const NO_OWN = new Set<string>();

beforeEach(() => {
  n = 0;
});

describe('rowSegments', () => {
  it('joins consecutive seats in a row and splits on x gaps (aisles)', () => {
    const a = seat(0);
    const b = seat(1);
    const c = seat(3); // aisle at x=2
    const d = seat(4);
    expect(rowSegments([a, b, c, d], PRICES).map((s) => s.map((x) => x.id))).toEqual([
      [a.id, b.id],
      [c.id, d.id],
    ]);
  });

  it('treats a wide seat as adjacent when prev.x + width === cur.x', () => {
    const wide = seat(0, { width: 2, maxOccupancy: 2, seatTypeCode: 'COUPLE' });
    const next = seat(2);
    expect(rowSegments([wide, next], PRICES)).toHaveLength(1);
  });

  it('splits segments at unavailable and unpriced seats and excludes them', () => {
    const a = seat(0);
    const broken = seat(1, { availability: 'unavailable' });
    const b = seat(2);
    const unpriced = seat(3, { seatTypeCode: 'NO_PRICE' });
    const c = seat(4);
    const segments = rowSegments([a, broken, b, unpriced, c], PRICES);
    expect(segments.map((s) => s.map((x) => x.id))).toEqual([[a.id], [b.id], [c.id]]);
  });
});

describe('isSelectable / effectiveSelection', () => {
  it('only available, priced seats are selectable; own held seats are too', () => {
    const ok = seat(0);
    const held = seat(1, { availability: 'held' });
    const sold = seat(2, { availability: 'sold' });
    const unpriced = seat(3, { seatTypeCode: 'NO_PRICE' });
    const own = seat(4, { availability: 'held' });
    const ownIds = new Set([own.id]);
    expect(isSelectable(ok, PRICES, NO_OWN, false)).toBe(true);
    expect(isSelectable(held, PRICES, NO_OWN, false)).toBe(false);
    expect(isSelectable(sold, PRICES, NO_OWN, false)).toBe(false);
    expect(isSelectable(unpriced, PRICES, NO_OWN, false)).toBe(false);
    expect(isSelectable(own, PRICES, ownIds, false)).toBe(true);
    expect(isSelectable(ok, PRICES, NO_OWN, true)).toBe(false); // readOnly
  });

  it('never lets an own seat override unavailable or sold state', () => {
    const unavailableOwn = seat(0, { availability: 'unavailable' });
    const soldOwn = seat(1, { availability: 'sold' });
    const unpricedOwn = seat(2, { seatTypeCode: 'NO_PRICE' });
    const ownIds = new Set([unavailableOwn.id, soldOwn.id, unpricedOwn.id]);
    expect(isSelectable(unavailableOwn, PRICES, ownIds, false)).toBe(false);
    expect(isSelectable(soldOwn, PRICES, ownIds, false)).toBe(false);
    expect(isSelectable(unpricedOwn, PRICES, ownIds, false)).toBe(false);
    expect(seatState(unavailableOwn, new Set([unavailableOwn.id]), ownIds, PRICES)).toBe(
      'unavailable',
    );
    expect(seatState(soldOwn, new Set([soldOwn.id]), ownIds, PRICES)).toBe('sold');
    expect(seatState(unpricedOwn, new Set([unpricedOwn.id]), ownIds, PRICES)).toBe('unavailable');
  });

  it('effectiveSelection drops seats that are no longer selectable', () => {
    const gone = seat(0, { availability: 'held' });
    const kept = seat(1);
    const result = effectiveSelection(
      new Set([gone.id, kept.id, 'missing']),
      [gone, kept],
      PRICES,
      NO_OWN,
    );
    expect([...result]).toEqual([kept.id]);
  });

  it('estimateTotal prices a wide seat once, not per person', () => {
    const couple = seat(0, { width: 2, maxOccupancy: 2, seatTypeCode: 'COUPLE' });
    expect(estimateTotal(new Set([couple.id]), [couple], PRICES)).toBe(200000);
  });
});

describe('orphanViolations', () => {
  it('flags a new orphan in the middle of a row', () => {
    const a = seat(0);
    const b = seat(1);
    const c = seat(2);
    const v = orphanViolations([a, b, c], PRICES, new Set([a.id, c.id]), NO_OWN);
    expect([...v]).toEqual([b.id]);
  });

  it('flags an orphan at the edge of a row', () => {
    const a = seat(0);
    const b = seat(1);
    const c = seat(2);
    const v = orphanViolations([a, b, c], PRICES, new Set([b.id, c.id]), NO_OWN);
    expect([...v]).toEqual([a.id]);
  });

  it('does not flag orphans in different segments', () => {
    const a = seat(0);
    const gap = seat(2);
    const c = seat(4);
    // selecting a leaves nothing free in segment 1; c alone is orphan BEFORE too
    const v = orphanViolations([a, gap, c], PRICES, new Set([a.id]), NO_OWN);
    expect(v.size).toBe(0);
  });

  it('does not penalise a gap that already existed before selection', () => {
    const a = seat(0);
    const held = seat(1, { availability: 'held' });
    const b = seat(2);
    // a and b are already lone free seats before anything is selected
    const v = orphanViolations([a, held, b], PRICES, new Set([a.id]), NO_OWN);
    expect(v.size).toBe(0);
  });

  it('ignores a lone couple seat gap', () => {
    const a = seat(0);
    const couple = seat(1, { width: 2, maxOccupancy: 2, seatTypeCode: 'COUPLE' });
    const b = seat(3);
    const v = orphanViolations([a, couple, b], PRICES, new Set([a.id, b.id]), NO_OWN);
    expect(v.size).toBe(0);
  });

  it('flags releasing an own seat that would leave it isolated (edit mode)', () => {
    const a = seat(0);
    const own = seat(1, { availability: 'held' });
    const b = seat(2);
    const ownIds = new Set([own.id]);
    // Deselecting own seat leaves it a free single between selected a and b.
    const v = orphanViolations([a, own, b], PRICES, new Set([a.id, b.id]), ownIds);
    expect([...v]).toEqual([own.id]);
    // And selecting all three clears it.
    expect(orphanViolations([a, own, b], PRICES, new Set([a.id, own.id, b.id]), ownIds).size).toBe(
      0,
    );
  });

  it('does not flag a pre-existing orphan next to unchanged own seats (edit baseline)', () => {
    const a = seat(0);
    const own = seat(1, { availability: 'held' });
    const b = seat(2);
    const ownIds = new Set([own.id]);
    // Own seats count as occupied in the BEFORE baseline, so a and b were
    // already isolated there — selecting a (and keeping own) adds nothing new.
    const v = orphanViolations([a, own, b], PRICES, new Set([a.id, own.id]), ownIds);
    expect(v.size).toBe(0);
  });

  it('flags the single middle seat when selecting both sides', () => {
    const edgeA = seat(0, { availability: 'sold' });
    const a = seat(1);
    const mid = seat(2);
    const b = seat(3);
    const edgeB = seat(4, { availability: 'sold' });
    const v = orphanViolations([edgeA, a, mid, b, edgeB], PRICES, new Set([a.id, b.id]), NO_OWN);
    expect([...v]).toEqual([mid.id]);
  });
});

describe('seatState', () => {
  it('keeps the "own" style only while an own seat stays selected', () => {
    const own = seat(0, { availability: 'held' });
    const other = seat(1, { availability: 'held' });
    const ownIds = new Set([own.id]);
    expect(seatState(own, new Set([own.id]), ownIds, PRICES)).toBe('own');
    expect(seatState(own, new Set(), ownIds, PRICES)).toBe('available');
    expect(seatState(other, new Set([other.id]), ownIds, PRICES)).toBe('selected');
    expect(seatState(other, new Set(), ownIds, PRICES)).toBe('held');
  });
});

describe('MAX_ORDER_SEATS', () => {
  it('is 8', () => {
    expect(MAX_ORDER_SEATS).toBe(8);
  });
});
